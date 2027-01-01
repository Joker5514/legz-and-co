/**
 * Legz & Co plugin contracts (modular monolith).
 *
 * Core (storefront, catalog, cart/checkout, orders, Owner Simple, Square)
 * must run with every plugin OFF. Plugins are replaceable provider adapters
 * behind these contracts; no vendor SDK is imported by core code, and no
 * secret value ever appears in this file — only env-var *names* used for a
 * presence check on the server.
 *
 * Modes: OFF (fail-closed default) -> DRAFT (human approves every output)
 * -> AUTO (narrow, pre-approved automation only). See docs/PLUGINS.md.
 */

export const PLUGIN_IDS = [
  "blog",
  "ai_calls",
  "customer_service",
  "outreach_social_ads",
  "design_studio",
  "virtual_try_on",
  "suppliers",
] as const;
export type PluginId = (typeof PLUGIN_IDS)[number];

export const PLUGIN_MODES = ["OFF", "DRAFT", "AUTO"] as const;
export type PluginMode = (typeof PLUGIN_MODES)[number];

export function isPluginId(value: unknown): value is PluginId {
  return typeof value === "string" && (PLUGIN_IDS as readonly string[]).includes(value);
}
export function isPluginMode(value: unknown): value is PluginMode {
  return typeof value === "string" && (PLUGIN_MODES as readonly string[]).includes(value);
}

export interface PluginDefinition {
  id: PluginId;
  label: string;
  /** Sourced primary provider; swappable behind the adapter interface. */
  primaryProvider: string;
  fallbackProviders: string[];
  /** Env-var names whose presence means "configured". Values never leave the server. */
  requiredEnv: string[];
  /** What AUTO is allowed to do without a human. Narrow by design. */
  autoScope: string;
  /** Pilot order after core is live (1 = first). */
  pilotOrder: number;
  /** Module manifest: what it is, where it shows, how to plug it in. */
  description: string;
  category: "content" | "service" | "growth" | "operations" | "creative";
  /** Customer-facing surface, or null = admin-only module. */
  customerSurface: string | null;
  /** Plain-English plug-in guidance. Env names only, never values. */
  credentialGuidance: string;
}

export const PLUGIN_DEFINITIONS: Record<PluginId, PluginDefinition> = {
  blog: {
    id: "blog",
    label: "Blog",
    primaryProvider: "internal",
    fallbackProviders: [],
    requiredEnv: [],
    autoScope: "Published posts are public. Drafts stay admin-only; publishing is always a human action.",
    description: "Shop blog: posts written in admin, public list/detail when switched on. No provider or credentials needed.",
    category: "content",
    customerSurface: "/blog",
    credentialGuidance: "No credentials — internal module. Switch to DRAFT to write, AUTO to show published posts to customers.",
    pilotOrder: 0,
  },
  design_studio: {
    id: "design_studio",
    label: "Text-bar shirt design studio",
    primaryProvider: "ideogram",
    fallbackProviders: ["recraft"],
    requiredEnv: ["IDEOGRAM_API_KEY"],
    autoScope: "Generate previews only; saving to cart always needs the spelling QA gate + customer action.",
    description: "Text-bar design previews for customers; generation runs through a provider adapter.",
    category: "creative",
    customerSurface: "/design-studio",
    credentialGuidance: "Set IDEOGRAM_API_KEY in the hosting environment (Ideogram dashboard > API keys). Never paste it in chat or the admin page.",
    pilotOrder: 1,
  },
  virtual_try_on: {
    id: "virtual_try_on",
    label: "Virtual Try-On",
    primaryProvider: "nvidia",
    fallbackProviders: ["gemini", "image-edit-provider", "internal-demo"],
    requiredEnv: [],
    autoScope: "Customer preview only: demo composite in the browser, or AI preview via NVIDIA free credits first, then Gemini (~$0.039/render) when keys are plugged in, capped store-wide per day. Never changes price, cart, or checkout.",
    description: "Customers preview a garment on their own photo or a stock pose at /try-on. Works as an honest in-browser demo with no key. With NVIDIA_API_KEY set, NVIDIA FLUX renders first on free trial credits (not unlimited — check build.nvidia.com); Gemini is the paid fallback and sees the actual garment image, NVIDIA describes it from the catalog name/color/size, so exact artwork fidelity is weaker on NVIDIA.",
    category: "creative",
    customerSurface: "/try-on",
    credentialGuidance: "No credentials needed for the demo preview. AI renders: set NVIDIA_API_KEY in hosting settings (free key from build.nvidia.com; free trial credits, amount unpublished, prototyping terms — not unlimited, check the balance there). Optional paid fallback: GEMINI_API_KEY (Google AI Studio; billing must be enabled, ~$0.039/render, no free tier). NVIDIA photo editing on the free preview endpoint is unverified — if it rejects real photos, renders fall through to Gemini automatically, or set NVIDIA_IMAGE_EDIT_ENABLED=0 to skip NVIDIA editing. Never paste keys in chat or the admin page.",
    pilotOrder: 6,
  },
  customer_service: {
    id: "customer_service",
    label: "Customer-service inbox",
    primaryProvider: "crisp",
    fallbackProviders: ["tidio", "internal"],
    requiredEnv: ["CUSTOMER_SERVICE_PROVIDER_API_KEY"],
    autoScope: "FAQ answers only. Money, refunds, complaints and order changes always hand off to a human.",
    description: "AI-assisted customer-service inbox with human handoff for money/refunds/complaints.",
    category: "service",
    customerSurface: null,
    credentialGuidance: "Set CUSTOMER_SERVICE_PROVIDER_API_KEY in the hosting environment after creating the provider account.",
    pilotOrder: 2,
  },
  suppliers: {
    id: "suppliers",
    label: "Supplier / sourcing (blanks, DTF, COGS)",
    primaryProvider: "jiffy",
    fallbackProviders: ["ss_activewear", "sanmar", "printify", "printful"],
    requiredEnv: ["SUPPLIER_PROVIDER_API_KEY"],
    autoScope: "Price/COGS lookups only. Never places a purchase order.",
    description: "Blank/DTF sourcing records and COGS math; live catalog search via provider. Never orders.",
    category: "operations",
    customerSurface: null,
    credentialGuidance: "Set SUPPLIER_PROVIDER_API_KEY in the hosting environment after the trade account exists.",
    pilotOrder: 3,
  },
  ai_calls: {
    id: "ai_calls",
    label: "AI call center (third-party voice runtime)",
    primaryProvider: "retell",
    fallbackProviders: ["twiml_voicemail_sms"],
    requiredEnv: ["RETELL_API_KEY", "TWILIO_PHONE_NUMBER"],
    autoScope: "Answer, FAQ, order status, SMS Square payment link, warm transfer. Never take card details by voice.",
    description: "Twilio-number AI call center: FAQ, order status, SMS Square payment link, warm transfer.",
    category: "service",
    customerSurface: null,
    credentialGuidance: "Set RETELL_API_KEY and TWILIO_PHONE_NUMBER in the hosting environment. Number stays Twilio-owned.",
    pilotOrder: 4,
  },
  outreach_social_ads: {
    id: "outreach_social_ads",
    label: "Outreach / social / ads posting",
    primaryProvider: "zernio",
    fallbackProviders: ["buffer"],
    requiredEnv: ["OUTREACH_PROVIDER_API_KEY"],
    autoScope: "Nothing posts without draft approval, even in AUTO; AUTO only schedules already-approved drafts.",
    description: "Customer sourcing/outreach drafts for social/email/SMS. Nothing sends/posts without approval.",
    category: "growth",
    customerSurface: null,
    credentialGuidance: "Set OUTREACH_PROVIDER_API_KEY in the hosting environment after creating the provider account.",
    pilotOrder: 5,
  },
};

/** Fail-closed: every plugin starts OFF. */
export const DEFAULT_PLUGIN_MODES: Record<PluginId, PluginMode> = {
  blog: "OFF",
  ai_calls: "OFF",
  customer_service: "OFF",
  outreach_social_ads: "OFF",
  design_studio: "OFF",
  virtual_try_on: "OFF",
  suppliers: "OFF",
};

/**
 * Parse persisted plugin settings (systemSettings `plugin_settings` JSON).
 * Anything missing, malformed or unrecognised collapses to OFF — a corrupt
 * row can never turn a plugin on.
 */
export function parsePluginModes(raw: unknown): Record<PluginId, PluginMode> {
  const modes = { ...DEFAULT_PLUGIN_MODES };
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return modes;
    }
  }
  if (!value || typeof value !== "object") return modes;
  const record = value as Record<string, unknown>;
  const nested =
    record.modes && typeof record.modes === "object"
      ? (record.modes as Record<string, unknown>)
      : record;
  for (const id of PLUGIN_IDS) {
    if (isPluginMode(nested[id])) modes[id] = nested[id];
  }
  return modes;
}

// ---------------------------------------------------------------------------
// Customer-service contract
// ---------------------------------------------------------------------------

export type HandoffTrigger = "money" | "refund" | "complaint" | "order_change";

const HANDOFF_PATTERNS: Record<HandoffTrigger, RegExp> = {
  money: /\b(charge|charged|billing|payment|paid|price match|discount code|coupon)\b/i,
  refund: /\b(refund|money back|return|exchange|chargeback)\b/i,
  complaint: /\b(complaint|angry|furious|terrible|awful|scam|rip ?off|never again|lawyer|bbb)\b/i,
  order_change: /\b(change|cancel|edit|update|wrong size|wrong address|swap)\b[^.?!]*\b(order|address|size|item)\b/i,
};

export function detectHandoffTriggers(message: string): HandoffTrigger[] {
  return (Object.keys(HANDOFF_PATTERNS) as HandoffTrigger[]).filter((t) =>
    HANDOFF_PATTERNS[t].test(message),
  );
}

export type CustomerServiceAction = "off" | "draft_reply" | "auto_faq" | "human_handoff";

export interface CustomerServicePlan {
  action: CustomerServiceAction;
  handoffTriggers: HandoffTrigger[];
  /** Link the conversation to a support ticket in core (support intake). */
  createSupportTicket: boolean;
}

/**
 * Decide what an inbound message may do under the current mode. Pure policy:
 * generating/sending the actual reply is the provider adapter's job, and the
 * stub refuses rather than faking one.
 */
export function planCustomerServiceReply(mode: PluginMode, message: string): CustomerServicePlan {
  const handoffTriggers = detectHandoffTriggers(message);
  if (mode === "OFF") return { action: "off", handoffTriggers, createSupportTicket: false };
  if (handoffTriggers.length > 0) {
    return { action: "human_handoff", handoffTriggers, createSupportTicket: true };
  }
  if (mode === "AUTO") return { action: "auto_faq", handoffTriggers, createSupportTicket: false };
  return { action: "draft_reply", handoffTriggers, createSupportTicket: false };
}

// ---------------------------------------------------------------------------
// Supplier / COGS contract
// ---------------------------------------------------------------------------

export interface SupplierProviderRecord {
  provider: string;
  kind: "blank" | "dtf" | "trade_blank" | "pod_fallback";
  /** Static sourcing note from Dec 23, 2026 research. Estimate, not a live price. */
  sourcingNote: string;
  estimateOnly: true;
}

export const SUPPLIER_PROVIDERS: SupplierProviderRecord[] = [
  {
    provider: "jiffy",
    kind: "blank",
    sourcingNote: "Gildan 5000 blanks from ~$2.28 (Dec 23 sourcing estimate; re-verify at signup). No account/purchase yet.",
    estimateOnly: true,
  },
  {
    provider: "dtf_gang",
    kind: "dtf",
    sourcingNote: "DTF gang sheet ~$2.50/design (Dec 23 sourcing estimate; re-verify).",
    estimateOnly: true,
  },
  {
    provider: "ss_activewear",
    kind: "trade_blank",
    sourcingNote: "S&S Activewear trade account route for blanks later; no account yet.",
    estimateOnly: true,
  },
  {
    provider: "sanmar",
    kind: "trade_blank",
    sourcingNote: "SanMar trade account route for blanks later; no account yet.",
    estimateOnly: true,
  },
  {
    provider: "printify",
    kind: "pod_fallback",
    sourcingNote: "POD fallback only — sourcing found POD does not work at $10 tee / $18 crew retail.",
    estimateOnly: true,
  },
  {
    provider: "printful",
    kind: "pod_fallback",
    sourcingNote: "POD fallback only — sourcing found POD does not work at $10 tee / $18 crew retail.",
    estimateOnly: true,
  },
];

export interface CogsInput {
  blankCents: number;
  printCents: number;
  packagingCents: number;
  /** Payment/platform fees attributable to the unit, in cents. */
  feesCents: number;
  retailCents: number;
}

export interface CogsResult extends CogsInput {
  cogsCents: number;
  marginCents: number;
  /** Gross margin as % of retail, 1 decimal. Negative when retail < COGS. */
  marginPercent: number;
  estimateOnly: true;
}

export function calculateCogs(input: CogsInput): CogsResult {
  for (const [key, value] of Object.entries(input)) {
    if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
      throw new Error(`COGS input ${key} must be a non-negative integer number of cents`);
    }
  }
  const cogsCents = input.blankCents + input.printCents + input.packagingCents + input.feesCents;
  const marginCents = input.retailCents - cogsCents;
  const marginPercent =
    input.retailCents === 0 ? 0 : Math.round((marginCents / input.retailCents) * 1000) / 10;
  return { ...input, cogsCents, marginCents, marginPercent, estimateOnly: true };
}

/** Sourcing reference points (estimates, Dec 23 2026 — re-verify before use). */
export const COGS_REFERENCE_ESTIMATES = {
  tee: { cogsCents: 515, retailCents: 1000, note: "Tee COGS ~$5.15 at $10 retail (estimate)." },
  crew: { cogsCents: 940, retailCents: 1800, note: "Crew COGS ~$9.40 trade at $18 retail (estimate)." },
} as const;

// ---------------------------------------------------------------------------
// Design studio contract
// ---------------------------------------------------------------------------

export const DESIGN_STYLES = ["bold-slogan", "vintage", "minimal", "retro", "streetwear"] as const;
export const DESIGN_SIZES = ["S", "M", "L", "XL", "2XL"] as const;
export const DESIGN_PLACEMENTS = ["front-center", "front-left-chest", "back-center"] as const;

export interface DesignStudioRequest {
  /** Free-text prompt from the text bar. */
  prompt: string;
  /** Exact words that must appear on the shirt, checked by spelling QA. */
  exactText: string;
  style: (typeof DESIGN_STYLES)[number];
  size: (typeof DESIGN_SIZES)[number];
  shirtColor: string;
  placement: (typeof DESIGN_PLACEMENTS)[number];
}

export type DesignQaStatus = "pending" | "pass" | "fail";

export interface DesignPreviewResult {
  imageUrl: string;
  /** Transparent print file (PNG with alpha). Required before save. */
  transparentPngUrl: string;
  /** Provider/OCR read-back of the words in the artwork. */
  spellingReadback: string;
  qaStatus: DesignQaStatus;
  provider: string;
}

function normalizeDesignText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Spelling QA gate: the read-back must match the requested exact text
 * (case/whitespace-insensitive) or the design cannot be saved to cart.
 */
export function evaluateDesignQa(
  exactText: string,
  preview: Pick<DesignPreviewResult, "spellingReadback" | "transparentPngUrl">,
): { qaStatus: DesignQaStatus; reason?: string } {
  if (!preview.transparentPngUrl) {
    return { qaStatus: "fail", reason: "No transparent print file (PNG with alpha) was produced." };
  }
  if (!preview.spellingReadback.trim()) {
    return { qaStatus: "pending", reason: "Spelling read-back has not run yet." };
  }
  if (normalizeDesignText(preview.spellingReadback) !== normalizeDesignText(exactText)) {
    return {
      qaStatus: "fail",
      reason: `Spelling read-back "${preview.spellingReadback}" does not match requested text "${exactText}".`,
    };
  }
  return { qaStatus: "pass" };
}

export interface SaveDesignToCartShape {
  productId: number;
  variantId?: number;
  quantity: number;
  customizationData: {
    kind: "design_studio";
    prompt: string;
    exactText: string;
    style: string;
    size: string;
    shirtColor: string;
    placement: string;
    imageUrl: string;
    transparentPngUrl: string;
    spellingReadback: string;
    qaStatus: "pass";
    provider: string;
    personalization: Record<string, string>;
  };
}

/**
 * Build the cart line for a generated design, preserving every
 * personalization field. Throws unless the spelling QA gate passes — a
 * misspelled shirt must never reach the cart.
 */
export function buildSaveDesignToCart(args: {
  productId: number;
  variantId?: number;
  quantity?: number;
  request: DesignStudioRequest;
  preview: DesignPreviewResult;
  personalization?: Record<string, string>;
}): SaveDesignToCartShape {
  const qa = evaluateDesignQa(args.request.exactText, args.preview);
  if (qa.qaStatus !== "pass") {
    throw new Error(`Design blocked by spelling QA gate: ${qa.reason ?? qa.qaStatus}`);
  }
  return {
    productId: args.productId,
    variantId: args.variantId,
    quantity: args.quantity ?? 1,
    customizationData: {
      kind: "design_studio",
      prompt: args.request.prompt,
      exactText: args.request.exactText,
      style: args.request.style,
      size: args.request.size,
      shirtColor: args.request.shirtColor,
      placement: args.request.placement,
      imageUrl: args.preview.imageUrl,
      transparentPngUrl: args.preview.transparentPngUrl,
      spellingReadback: args.preview.spellingReadback,
      qaStatus: "pass",
      provider: args.preview.provider,
      personalization: args.personalization ?? {},
    },
  };
}

// ---------------------------------------------------------------------------
// AI calls + outreach contracts (documented shapes; adapters are stubs)
// ---------------------------------------------------------------------------

export type AiCallEventType =
  | "call_started"
  | "recording_announced"
  | "faq_answered"
  | "order_status_given"
  | "sms_payment_link_sent"
  | "warm_transfer_requested"
  | "voicemail_left"
  | "call_ended";

export interface AiCallEvent {
  type: AiCallEventType;
  /** Randy-owned call id; provider ids are stored as opaque references only. */
  callId: string;
  providerCallRef?: string;
  at: string;
  detail?: Record<string, string>;
}

export const AI_CALL_GUARDRAILS = {
  neverCardByVoice: true,
  paymentBySmsSquareLinkOnly: true,
  recordingAnnouncementRequired: true,
  fallback: "TwiML -> shop cell -> voicemail + SMS",
  numberOwnership: "Twilio-owned number so the voice runtime (Retell) can be swapped without changing the public number.",
} as const;

export interface OutreachDraft {
  channel: "facebook" | "instagram" | "tiktok" | "x" | "email" | "sms";
  body: string;
  mediaUrl?: string;
  /** Draft-approval gate: nothing posts until a human approves, in any mode. */
  approval: "pending" | "approved" | "rejected";
  scheduledFor?: string;
}
