/**
 * Inbound webhooks: Meta (Messenger/Instagram), Twilio SMS/WhatsApp/Voice,
 * generic email/shared-secret. Registered BEFORE the JSON parser where raw
 * bodies are needed for signature verification. Unconfigured secret =>
 * 503, never accept unverified events.
 */
import express, { type Express } from "express";
import { verifyMetaSignature, verifyTwilioSignature, verifySharedSecret, normalizeMetaPayload, normalizeTwilioMessage } from "./channels";
import { handleCustomerMessage } from "./routers/ops";
import { addCall, getSettings, notifyOwner, addReceipt, createEscalationTicket, recordOptOut } from "./opsStore";
import { FailureTracker, consentSignal } from "./phase4";
const callFailures = new FailureTracker();
import { answerWithAi } from "./customerService";
import { getKb } from "./opsStore";
import { twimlGreeting, twimlAnswer, twimlVoicemailDone, isBusinessHours } from "./voice";
import { getProducts } from "./db";
import { rateLimited as ipRateLimited, positiveIntEnv } from "./rateLimit";
import { safeError } from "./logRedact";

/** Per-IP webhook ceiling (audit High): signature checks and AI work
 *  are not free; a flood gets 429 before either runs. */
function webhookRateLimited(req: any): boolean {
  return ipRateLimited("webhook:" + (req.ip ?? req.socket?.remoteAddress ?? "unknown"), positiveIntEnv("WEBHOOK_PER_MINUTE", 300));
}

function publicBase(req: any): string {
  return process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}`;
}

export function registerOpsWebhooks(app: Express) {
  // Meta verification handshake
  app.get("/api/webhooks/meta", (req, res) => {
    const mode = req.query["hub.mode"], token = req.query["hub.verify_token"], challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && process.env.META_WEBHOOK_VERIFY_TOKEN && token === process.env.META_WEBHOOK_VERIFY_TOKEN)
      return res.status(200).send(String(challenge ?? ""));
    return res.status(403).send("Forbidden");
  });
  app.post("/api/webhooks/meta", express.raw({ type: "*/*", limit: "2mb" }), async (req, res) => {
    if (webhookRateLimited(req)) return res.status(429).json({ error: "Too many requests" });
    const secret = process.env.META_APP_SECRET;
    if (!secret) return res.status(503).json({ error: "Meta webhook not configured" });
    if (!verifyMetaSignature(req.body as Buffer, req.get("x-hub-signature-256"), secret))
      return res.status(401).json({ error: "Invalid signature" });
    // M3: process first, then acknowledge. A failure returns 500 so Meta
    // redelivers; duplicates are dropped by externalId in handleCustomerMessage.
    let payload: any;
    try { payload = JSON.parse((req.body as Buffer).toString("utf8")); }
    catch { return res.status(400).json({ error: "Invalid JSON" }); }
    try {
      for (const msg of normalizeMetaPayload(payload)) {
        await handleCustomerMessage({
          channel: msg.channel, sessionId: `${msg.channel}:${msg.senderId}`,
          message: msg.body, senderId: msg.senderId, senderName: msg.senderName, externalId: msg.externalId,
        });
      }
    } catch (e) {
      console.error("[meta webhook]", safeError(e));
      return res.status(500).json({ error: "Processing failed" });
    }
    return res.status(200).json({ received: true });
  });

  // Twilio SMS / WhatsApp
  const twilioMessage = (channel: "sms" | "whatsapp") => async (req: any, res: any) => {
    if (webhookRateLimited(req)) return res.status(429).send("Too many requests");
    const token = process.env.TWILIO_AUTH_TOKEN;
    if (!token) return res.status(503).send("Twilio not configured");
    const url = `${publicBase(req)}/api/webhooks/twilio/${channel}`;
    if (!verifyTwilioSignature(url, req.body ?? {}, req.get("x-twilio-signature"), token))
      return res.status(401).send("Invalid signature");
    const msg = normalizeTwilioMessage(req.body ?? {}, channel);
    let r;
    try {
      r = await handleCustomerMessage({
        channel, sessionId: `${channel}:${msg.senderId}`, message: msg.body,
        senderId: msg.senderId, senderName: msg.senderName, externalId: msg.externalId,
      });
    } catch (e) {
      // M3: never leave Twilio hanging; 500 lets it retry.
      console.error("[twilio webhook]", safeError(e));
      return res.status(500).type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
    }
    // If AUTO sent via API already, ack empty; if draft/escalated, no TwiML reply.
    res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
    return r;
  };
  app.post("/api/webhooks/twilio/sms", express.urlencoded({ extended: false }), twilioMessage("sms"));
  app.post("/api/webhooks/twilio/whatsapp", express.urlencoded({ extended: false }), twilioMessage("whatsapp"));

  // Generic email / form intake with shared secret header
  app.post("/api/webhooks/email", express.json({ limit: "1mb" }), async (req, res) => {
    if (webhookRateLimited(req)) return res.status(429).json({ error: "Too many requests" });
    if (!process.env.INBOUND_WEBHOOK_SECRET) return res.status(503).json({ error: "Inbound webhook not configured" });
    if (!verifySharedSecret(req.get("x-legz-secret"), process.env.INBOUND_WEBHOOK_SECRET))
      return res.status(401).json({ error: "Invalid secret" });
    const { from, name, subject, body, messageId } = req.body ?? {};
    if (!from || !body) return res.status(400).json({ error: "from and body required" });
    try {
      const r = await handleCustomerMessage({
        channel: "email", sessionId: `email:${from}`, message: `${subject ? subject + "\n" : ""}${body}`.slice(0, 2000),
        senderId: from, senderName: name, externalId: messageId,
      });
      return res.json({ received: true, intent: r.intent, escalated: r.escalate });
    } catch (e) {
      console.error("[email webhook]", safeError(e));
      return res.status(500).json({ error: "Processing failed" });
    }
  });

  // ---- Twilio Voice ----
  const voiceGuard = (path: string) => (req: any, res: any, next: any) => {
    if (webhookRateLimited(req)) return res.status(429).send("Too many requests");
    const token = process.env.TWILIO_AUTH_TOKEN;
    if (!token) return res.status(503).type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Phone service is not configured yet. Please message us on the website.</Say></Response>`);
    const url = `${publicBase(req)}${path}`;
    if (!verifyTwilioSignature(url, req.body ?? {}, req.get("x-twilio-signature"), token))
      return res.status(401).send("Invalid signature");
    next();
  };
  app.post("/api/voice/incoming", express.urlencoded({ extended: false }), voiceGuard("/api/voice/incoming"), async (req: any, res: any) => {
    const settings = await getSettings();
    const afterHours = !isBusinessHours(new Date(), settings.businessHours.start, settings.businessHours.end, settings.businessHours.timezone);
    await addCall({ callSid: req.body.CallSid, fromNumber: req.body.From, toNumber: req.body.To, transcript: "", outcome: afterHours ? "after-hours greeting" : "greeting" });
    res.type("text/xml").send(twimlGreeting({ afterHours }));
  });
  app.post("/api/voice/gather", express.urlencoded({ extended: false }), voiceGuard("/api/voice/gather"), async (req: any, res: any) => {
    const speech = String(req.body.SpeechResult ?? "").trim();
    const settings = await getSettings();
    if (!speech) return res.type("text/xml").send(twimlGreeting({}));
    const kb = await getKb();
    let products: any[] = []; try { products = await getProducts(20, 0) as any[]; } catch { /* demo */ }
    const priorFailures = callFailures.get(req.body.CallSid ?? req.body.From ?? "call");
    // H5: the phone AI speaks answers only in AUTO; DRAFT/OFF take a message for the owner.
    const answer = settings.aiEnabled && (settings.modes.phone ?? "draft") === "auto"
      ? await answerWithAi(speech, { kb, products, priorFailures })
      : { intent: "human" as const, reply: "Thanks for calling. The owner will follow up.", escalate: true, escalationReason: "Phone AI off", confidence: 1, source: "escalation" as const };
    await addCall({
      callSid: req.body.CallSid, fromNumber: req.body.From, toNumber: req.body.To,
      transcript: `Caller: ${speech}\nAI: ${answer.reply}`, summary: speech.slice(0, 200),
      intent: answer.intent, outcome: answer.escalate ? "escalated" : "answered", escalated: answer.escalate,
    });
    callFailures.record(req.body.CallSid ?? req.body.From ?? "call", answer.escalate || answer.confidence < 0.5);
    if (answer.escalate) {
      const ticketId = await createEscalationTicket(
        `[phone] ${answer.escalationReason ?? "Handoff"}`,
        `Caller: ${speech}\nAI reply: ${answer.reply}\nHandoff context: from=${req.body.From} intent=${answer.intent} priorFailures=${priorFailures} transfer=${process.env.OWNER_TRANSFER_NUMBER ? "configured" : "voicemail"}`,
        answer.intent);
      await notifyOwner("call", `Call handoff: ${answer.escalationReason ?? answer.intent}`, speech.slice(0, 300), "ticket", ticketId);
    }
    await addReceipt({ kind: "phone_call", channel: "phone", target: req.body.From,
      status: "sent", providerId: req.body.CallSid, actor: "ai",
      detail: answer.escalate ? `handoff: ${answer.escalationReason ?? answer.intent}` : `answered: ${answer.intent}` });
    res.type("text/xml").send(twimlAnswer(answer.reply, { escalate: answer.escalate, transferNumber: process.env.OWNER_TRANSFER_NUMBER }));
  });
  app.post("/api/voice/voicemail", express.urlencoded({ extended: false }), voiceGuard("/api/voice/voicemail"), async (req: any, res: any) => {
    const speech = String(req.body.SpeechResult ?? "").trim();
    await addCall({ callSid: req.body.CallSid, fromNumber: req.body.From, transcript: `Voicemail: ${speech}`, summary: speech.slice(0, 200), outcome: "voicemail", escalated: true });
    await notifyOwner("voicemail", "New voicemail", speech.slice(0, 300), "call");
    await addReceipt({ kind: "phone_call", channel: "phone", target: req.body.From,
      status: "sent", providerId: req.body.CallSid, actor: "system", detail: "voicemail left for owner" });
    res.type("text/xml").send(twimlVoicemailDone());
  });
  app.post("/api/voice/status", express.urlencoded({ extended: false }), voiceGuard("/api/voice/status"), async (req: any, res: any) => {
    await addCall({ callSid: req.body.CallSid, durationSec: Number(req.body.CallDuration ?? 0) || undefined, outcome: req.body.CallStatus });
    res.status(200).send("ok");
  });
}
