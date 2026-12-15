/**
 * AI phone calls via Twilio Programmable Voice (primary path — cheapest
 * pay-as-you-go, no platform fee; see docs/ai-operations.md for costs vs
 * ConversationRelay/Vapi/Retell). TwiML <Gather input="speech"> loop answers
 * from the same customer-service core. No live number until Randy buys one
 * and points it at /api/voice/incoming.
 */
import { BRAND } from "@shared/brand";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function isBusinessHours(now = new Date(), start = "09:00", end = "18:00", timezone = "America/Chicago"): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone }).format(now);
    const [h, m] = parts.split(":").map(Number);
    const cur = h * 60 + m;
    const [sh, sm] = start.split(":").map(Number);
    const [eh, em] = end.split(":").map(Number);
    return cur >= sh * 60 + sm && cur < eh * 60 + em;
  } catch { return true; }
}

export function twimlGreeting(opts: { afterHours?: boolean; actionUrl?: string } = {}): string {
  const action = opts.actionUrl || "/api/voice/gather";
  const intro = opts.afterHours
    ? `Thanks for calling ${BRAND.name}. We're closed right now, but I can still help with pricing, sizing, shipping, and order questions, or take a message for the owner.`
    : `Thanks for calling ${BRAND.name}, custom apparel in Mobile. I can help with custom designs, pricing, sizing, shipping, or an order. What can I do for you?`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" speechTimeout="auto" action="${esc(action)}" method="POST"><Say>${esc(intro)}</Say></Gather><Say>I didn't catch that. Please call back or message us on the website. Goodbye.</Say></Response>`;
}

export function twimlAnswer(reply: string, opts: { escalate?: boolean; transferNumber?: string; actionUrl?: string } = {}): string {
  const action = opts.actionUrl || "/api/voice/gather";
  if (opts.escalate && opts.transferNumber) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${esc(reply)} Let me connect you to the owner.</Say><Dial>${esc(opts.transferNumber)}</Dial><Say>The owner couldn't pick up. We've saved your message and they'll call you back. Goodbye.</Say></Response>`;
  }
  if (opts.escalate) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${esc(reply)}</Say><Gather input="speech" speechTimeout="auto" action="/api/voice/voicemail" method="POST"><Say>After the tone, leave your name, number, and what you need.</Say></Gather></Response>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${esc(reply)}</Say><Gather input="speech" speechTimeout="auto" action="${esc(action)}" method="POST"><Say>Anything else I can help with?</Say></Gather><Say>Thanks for calling ${esc(BRAND.name)}. Goodbye.</Say></Response>`;
}

export function twimlVoicemailDone(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Got it — the owner has your message and will follow up during business hours. Thanks for calling ${esc(BRAND.name)}. Goodbye.</Say></Response>`;
}
