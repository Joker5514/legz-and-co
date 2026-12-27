/**
 * Legz and Co AI customer-service core.
 * Deterministic KB/rules first (works with NO LLM key), optional
 * OpenAI-compatible LLM (LLM_API_KEY/LLM_BASE_URL/LLM_MODEL) or the existing
 * Manus Forge helper, strictly grounded in the KB. Anything outside the KB,
 * complaints/refunds/legal/angry/human requests -> escalate, never invent
 * prices or policies, never promise refunds/discounts.
 */
import { BRAND } from "@shared/brand";
import { handoffDecision, HANDOFF_REPLY } from "./phase4";
import { aiBudgetExhausted } from "./rateLimit";

export type Intent =
  | "order_status" | "pricing" | "custom_design" | "shipping" | "returns"
  | "sizing" | "payment" | "complaint" | "refund" | "human" | "greeting" | "other";

export interface KbEntry { slug: string; category: string; title: string; body: string; enabled?: boolean }
export interface ProductLite { id: number; name: string; basePrice: string | number; description?: string | null }
export interface CsAnswer {
  intent: Intent; reply: string; confidence: number; escalate: boolean;
  escalationReason?: string; source: "kb" | "llm" | "escalation" | "order";
}

export const DEFAULT_KB: KbEntry[] = [
  { slug: "shipping", category: "shipping", title: "Shipping", body: "Pickup, local delivery, shipping fees, free-shipping threshold, tax, and turnaround are set by the store owner and shown at checkout before you pay. You will get an order confirmation after checkout; tracking is shared once your order ships. Custom pieces are made to order, so please allow the turnaround shown at checkout before shipping." },
  { slug: "returns", category: "returns", title: "Returns & exchanges", body: "If something arrives damaged, misprinted, or wrong, contact us with your order number and a photo and we will make it right. Because custom items are printed to order, we cannot accept returns for change of mind or wrong size ordered — please check the size chart before ordering. Refund decisions are always confirmed by the owner; the assistant cannot approve a refund on its own." },
  { slug: "sizing", category: "sizing", title: "Sizing", body: "Sizes vary by garment. Check the size options on each product page, and if you are between sizes we recommend sizing up for a relaxed fit. Tell us the product name and your usual size and we can help you pick." },
  { slug: "custom", category: "custom_design", title: "Custom designs", body: "Yes — custom apparel is what Legz and Co does. Use the design customizer / AI design generator on the website, or describe your idea (text, colors, placement, garment) and we will help. For group, team, church, or event orders, tell us quantities and your deadline so the owner can quote bulk pricing." },
  { slug: "payment", category: "payment", title: "Payment", body: "Checkout is handled securely through Square. We never see or store your card number. If checkout is in demo mode on the site, no charge is made and the order is recorded for follow-up only." },
  { slug: "order-status", category: "order_status", title: "Order status", body: "To check an order, share your order number and the email used at checkout. For privacy we can only discuss an order after that verification." },
  { slug: "hours", category: "general", title: "Hours & contact", body: `${BRAND.name} is a custom apparel shop in Mobile, Alabama. The AI assistant answers here 24/7; anything needing the owner is escalated and answered during business hours.` },
];

const RULES: Array<[Intent, RegExp]> = [
  ["human", /\b(human|real person|talk to (someone|a person|the owner)|owner|manager|call me|phone number)\b/i],
  ["refund", /\b(refund|money back|chargeback|dispute (the )?charge)\b/i],
  ["complaint", /\b(angry|furious|terrible|awful|worst|scam|rip ?off|never (arrived|received|got)|damaged|misprint|wrong (item|order|size sent)|broken|complaint|lawyer|legal|sue|bbb)\b/i],
  ["order_status", /\b(order status|where('?s| is) my order|track(ing)?|order #?\d+|shipped|delivery status)\b/i],
  ["returns", /\b(return|exchange|send (it )?back)\b/i],
  ["shipping", /\b(ship|shipping|delivery|how long|turnaround|arrive|pickup|pick up)\b/i],
  ["sizing", /\b(sizes?|sizing|fit|small|medium|large|xl|2xl|3xl)\b/i],
  ["payment", /\b(pay|payment|card|square|cash ?app|venmo|checkout|charged)\b/i],
  ["custom_design", /\b(custom|design|logo|print (my|a)|bulk|team|church|event|group order|quote)\b/i],
  ["pricing", /\b(price|cost|how much|discount|deal|sale|coupon)\b/i],
  ["greeting", /^\s*(hi|hello|hey|yo|good (morning|afternoon|evening))\b/i],
];

export function classifyIntent(message: string): Intent {
  for (const [intent, re] of RULES) if (re.test(message)) return intent;
  return "other";
}

export function escalationFor(intent: Intent, message: string): string | null {
  if (intent === "human") return "Customer asked for a human";
  if (intent === "refund") return "Refund request — owner decision required";
  if (intent === "complaint") return "Complaint / possible legal or chargeback risk";
  if (/\b(discount|free|waive|exception)\b/i.test(message) && intent === "pricing")
    return "Discount/exception request — owner decision required";
  return null;
}

function kbFor(intent: Intent, kb: KbEntry[]): KbEntry | undefined {
  const map: Partial<Record<Intent, string>> = {
    shipping: "shipping", returns: "returns", sizing: "sizing",
    custom_design: "custom", payment: "payment", order_status: "order-status",
  };
  const slug = map[intent];
  return kb.find((e) => e.slug === slug && e.enabled !== false);
}

export interface OrderLookupResult { found: boolean; status?: string; paymentStatus?: string; total?: string }

export function answerFromKb(
  message: string,
  opts: { kb?: KbEntry[]; products?: ProductLite[]; order?: OrderLookupResult; priorFailures?: number } = {},
): CsAnswer {
  const kb = opts.kb?.length ? opts.kb : DEFAULT_KB;
  const intent = classifyIntent(message);
  // Phase 4 human handoff: distress/legal/repeated-failure etc. hand off
  // before any KB/LLM improvisation on prices or policies.
  const handoff = handoffDecision(message, { priorFailures: opts.priorFailures });
  if (handoff.handoff && handoff.reason !== "discount") {
    return {
      intent, confidence: 0.95, escalate: true, source: "escalation",
      escalationReason: `HANDOFF:${handoff.reason} — ${handoff.detail}`,
      reply: handoff.reason === "distress"
        ? "I'm so sorry you're dealing with this. I'm getting the owner on it personally right now with everything you've shared — you don't need to repeat yourself. If this is an emergency, please call 911 first."
        : HANDOFF_REPLY,
    };
  }
  const esc = escalationFor(intent, message) ??
    (handoff.handoff ? `HANDOFF:${handoff.reason} — ${handoff.detail}` : null);
  if (esc) {
    return {
      intent, confidence: 0.95, escalate: true, escalationReason: esc, source: "escalation",
      reply: intent === "human"
        ? "Of course — I'm passing this to the owner now. Leave the best phone or email and what you need, and they'll follow up during business hours. Anything else I can answer meanwhile?"
        : "I'm sorry about that — I want this handled right, so I'm escalating it to the owner with everything you've shared. They'll follow up during business hours. Can you share your order number and the email used at checkout so they can pull it up fast?",
    };
  }
  if (intent === "greeting") {
    return { intent, confidence: 0.9, escalate: false, source: "kb",
      reply: `Hey! Welcome to ${BRAND.name} — ${BRAND.tagline}. Ask me about custom designs, pricing, sizing, shipping, or an order, and I'll help or get the owner on it.` };
  }
  if (intent === "order_status" && opts.order) {
    if (opts.order.found) {
      return { intent, confidence: 0.95, escalate: false, source: "order",
        reply: `Found it. Your order status is "${opts.order.status}" and payment status is "${opts.order.paymentStatus}"${opts.order.total ? `, total $${opts.order.total}` : ""}. Anything else?` };
    }
    return { intent, confidence: 0.6, escalate: true, source: "escalation",
      escalationReason: "Order lookup failed verification",
      reply: "I couldn't verify that order with the details given. Double-check the order number and checkout email — and I'm flagging the owner to look as well so you're not stuck." };
  }
  if (intent === "pricing" && opts.products?.length) {
    const named = opts.products.filter((p) =>
      message.toLowerCase().includes(p.name.toLowerCase().split(" ")[0]));
    const list = (named.length ? named : opts.products.slice(0, 5))
      .map((p) => `${p.name} — $${Number(p.basePrice).toFixed(2)}`).join("; ");
    return { intent, confidence: 0.85, escalate: false, source: "kb",
      reply: `Here's current pricing from the catalog: ${list}. Custom/bulk quotes depend on quantity and design — tell me what you're making and I'll get the owner to quote it.` };
  }
  const entry = kbFor(intent, kb);
  if (entry) return { intent, confidence: 0.85, escalate: false, source: "kb", reply: entry.body };
  // Keyword search across KB before giving up
  const words = message.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const scored = kb.filter((e) => e.enabled !== false)
    .map((e) => ({ e, s: words.filter((w) => (e.title + " " + e.body).toLowerCase().includes(w)).length }))
    .sort((a, b) => b.s - a.s);
  if (scored[0]?.s >= 2) return { intent, confidence: 0.65, escalate: false, source: "kb", reply: scored[0].e.body };
  return { intent, confidence: 0.3, escalate: true, source: "escalation",
    escalationReason: "Low confidence — outside knowledge base",
    reply: "Good question — I don't want to guess on that. I'm sending it to the owner and they'll answer during business hours. Meanwhile, I can help with pricing, sizing, shipping, custom designs, or order status." };
}

/** Optional LLM polish, grounded ONLY in KB + catalog. Falls back silently. */
export async function answerWithAi(
  message: string,
  opts: { kb?: KbEntry[]; products?: ProductLite[]; order?: OrderLookupResult; priorFailures?: number; env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch } = {},
): Promise<CsAnswer> {
  const base = answerFromKb(message, opts);
  if (base.escalate || base.source === "order") return base;
  const env = opts.env ?? process.env;
  const apiKey = env.LLM_API_KEY || env.BUILT_IN_FORGE_API_KEY;
  if (!apiKey) return base;
  // Global daily budget: inbound webhooks/voice can drive this without
  // an account, so the KB answer is the ceiling once budget is spent.
  if (aiBudgetExhausted(1, env)) return base;
  const baseUrl = (env.LLM_BASE_URL || env.BUILT_IN_FORGE_API_URL || "https://forge.manus.im").replace(/\/$/, "");
  const model = env.LLM_MODEL || "gemini-2.5-flash";
  const kb = (opts.kb?.length ? opts.kb : DEFAULT_KB).filter((e) => e.enabled !== false);
  const context = [
    ...kb.map((e) => `[${e.title}] ${e.body}`),
    ...(opts.products ?? []).slice(0, 10).map((p) => `[Product] ${p.name} $${Number(p.basePrice).toFixed(2)}`),
  ].join("\n");
  try {
    const res = await (opts.fetchFn ?? fetch)(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model, max_tokens: 400,
        messages: [
          { role: "system", content: `You are the ${BRAND.name} customer-service assistant. Answer ONLY from the facts below. Never invent prices, policies, discounts, or refund promises. If the facts don't cover it, say the owner will follow up. Be brief and friendly.\n\nFACTS:\n${context}` },
          { role: "user", content: message.slice(0, 1000) },
        ],
      }),
    });
    if (!res.ok) return base;
    const data: any = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text === "string" && text.trim()) return { ...base, reply: text.trim(), source: "llm" };
    return base;
  } catch { return base; }
}

export function dailyDigest(input: {
  date: string; ordersToday: number; revenueToday: string; paymentMode: string;
  openTickets: number; escalations: number; inboxAwaiting: number;
  postsAwaiting: number; callsToday: number; decisions: string[];
}): string {
  const lines = [
    `${BRAND.name} daily digest — ${input.date}`,
    `Orders today: ${input.ordersToday} (${input.paymentMode} mode) · Revenue: $${input.revenueToday}`,
    `Open tickets: ${input.openTickets} · Escalations needing you: ${input.escalations}`,
    `Inbox drafts awaiting approval: ${input.inboxAwaiting} · Posts awaiting approval: ${input.postsAwaiting} · Calls today: ${input.callsToday}`,
  ];
  lines.push(input.decisions.length
    ? `Decisions only you can make:\n${input.decisions.map((d) => `- ${d}`).join("\n")}`
    : "Nothing needs your decision right now. The AI has the rest.");
  return lines.join("\n");
}
