/**
 * Unified inbox channels: signature verification, payload normalization,
 * outbound senders. Missing token => {status:"queued_not_connected"} —
 * never reported as sent. Modes OFF/DRAFT/AUTO gate every AI reply.
 */
import { createHmac, timingSafeEqual } from "crypto";
import type { Mode } from "./opsStore";

export function verifyMetaSignature(rawBody: Buffer | string, header: string | undefined, appSecret: string | undefined): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const got = header.slice("sha256=".length);
  return got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

/** Twilio: base64(HMAC-SHA1(authToken, url + sorted key+value params)) */
export function verifyTwilioSignature(url: string, params: Record<string, string>, header: string | undefined, authToken: string | undefined): boolean {
  if (!authToken || !header) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = createHmac("sha1", authToken).update(data).digest("base64");
  return header.length === expected.length && timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

export function verifySharedSecret(header: string | undefined, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  return header.length === secret.length && timingSafeEqual(Buffer.from(header), Buffer.from(secret));
}

export interface InboundMessage {
  channel: string; externalId?: string; senderId?: string; senderName?: string; body: string;
}

/** Meta Messenger / Instagram DM webhook payload -> normalized messages. */
export function normalizeMetaPayload(payload: any): InboundMessage[] {
  const out: InboundMessage[] = [];
  const object = payload?.object;
  for (const entry of payload?.entry ?? []) {
    for (const ev of entry?.messaging ?? []) {
      const text = ev?.message?.text;
      if (!text || ev?.message?.is_echo) continue;
      out.push({
        channel: object === "instagram" ? "instagram" : "messenger",
        externalId: ev.message.mid, senderId: ev.sender?.id, body: String(text),
      });
    }
    // Page feed comments
    for (const change of entry?.changes ?? []) {
      const v = change?.value;
      if (change?.field === "feed" && v?.item === "comment" && v?.message) {
        out.push({ channel: "messenger", externalId: v.comment_id, senderId: v.from?.id, senderName: v.from?.name, body: String(v.message) });
      }
      if (change?.field === "comments" && v?.text) {
        out.push({ channel: "instagram", externalId: v.id, senderId: v.from?.id, senderName: v.from?.username, body: String(v.text) });
      }
    }
  }
  return out;
}

export function normalizeTwilioMessage(params: Record<string, string>, channel: "sms" | "whatsapp"): InboundMessage {
  return {
    channel, externalId: params.MessageSid || params.SmsSid,
    senderId: params.From, senderName: params.ProfileName, body: params.Body ?? "",
  };
}

export type SendResult = { status: "sent" | "queued_not_connected" | "failed"; detail?: string; providerId?: string };

export function buildMetaSendRequest(channel: string, recipientId: string, text: string, env: NodeJS.ProcessEnv = process.env) {
  const version = env.META_GRAPH_VERSION || "v21.0";
  if (channel === "whatsapp") {
    return {
      url: `https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      token: env.WHATSAPP_ACCESS_TOKEN,
      body: { messaging_product: "whatsapp", to: recipientId.replace(/^whatsapp:/, ""), type: "text", text: { body: text } },
    };
  }
  return {
    url: `https://graph.facebook.com/${version}/${env.META_PAGE_ID || "me"}/messages`,
    token: env.META_PAGE_ACCESS_TOKEN,
    body: { recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text } },
  };
}

export async function sendChannelMessage(
  channel: string, recipientId: string, text: string,
  env: NodeJS.ProcessEnv = process.env, fetchFn: typeof fetch = fetch,
): Promise<SendResult> {
  try {
    if (channel === "website") return { status: "sent", detail: "Delivered in website chat" };
    if (channel === "messenger" || channel === "instagram" || channel === "whatsapp") {
      const req = buildMetaSendRequest(channel, recipientId, text, env);
      if (!req.token || (channel === "whatsapp" && !env.WHATSAPP_PHONE_NUMBER_ID))
        return { status: "queued_not_connected", detail: `${channel} token not configured` };
      const res = await fetchFn(req.url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${req.token}` }, body: JSON.stringify(req.body) });
      if (!res.ok) return { status: "failed", detail: `Meta ${res.status}` };
      const data: any = await res.json().catch(() => ({}));
      return { status: "sent", providerId: data.message_id || data.messages?.[0]?.id };
    }
    if (channel === "sms") {
      if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_PHONE_NUMBER)
        return { status: "queued_not_connected", detail: "Twilio SMS not configured" };
      const res = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64") },
        body: new URLSearchParams({ To: recipientId, From: env.TWILIO_PHONE_NUMBER, Body: text }).toString(),
      });
      if (!res.ok) return { status: "failed", detail: `Twilio ${res.status}` };
      const data: any = await res.json().catch(() => ({}));
      return { status: "sent", providerId: data.sid };
    }
    if (channel === "email") {
      if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return { status: "queued_not_connected", detail: "Email provider (Resend) not configured" };
      const res = await fetchFn("https://api.resend.com/emails", {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env.RESEND_API_KEY}` },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [recipientId], subject: "Re: your message to Legz and Co", text }),
      });
      if (!res.ok) return { status: "failed", detail: `Resend ${res.status}` };
      return { status: "sent" };
    }
    // tiktok / x DMs: no general send API without approved app scopes
    return { status: "queued_not_connected", detail: `${channel} DM sending requires approved app scopes — reply in the ${channel} app or connect an approved integration` };
  } catch (e: any) {
    return { status: "failed", detail: String(e?.message ?? e) };
  }
}

/** Mode gating: what happens to an AI reply. DRAFT never sends. */
export function gateReply(mode: Mode, escalate: boolean): "send" | "draft" | "none" {
  if (mode === "off") return "none";
  if (mode === "draft") return "draft";
  return escalate ? "draft" : "send"; // AUTO still holds escalations for owner
}
