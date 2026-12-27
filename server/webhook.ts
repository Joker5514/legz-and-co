import type { Express, Request, Response } from "express";
import express from "express";
import { getDb } from "./db";
import { verifySquareSignature } from "./square";
import { addReceipt, notifyOwner } from "./opsStore";
import { isPaymentsPaused, isSquareDeadLetterOutcome, processSquareEvent, holdSquareEvent } from "./payments";
import { rateLimited, positiveIntEnv } from "./rateLimit";
import { safeError } from "./logRedact";

/**
 * Square webhook. Registered BEFORE the JSON body parser so the raw body
 * is available for signature verification. Refuses (503) when the
 * signature key / notification URL are not configured - never accepts
 * unverified events.
 *
 * Kill switch ON (C1): the full verified payload is persisted in
 * heldWebhookEvents BEFORE acknowledging, and is replayed through the same
 * idempotent handler when the owner lifts the switch.
 *
 * Normal path (C2): processSquareEvent records the event id and applies a
 * forward-only state change in one transaction, so duplicates and late
 * payment.updated events can never regress a shipped/refunded order.
 */
export async function handleSquareWebhook(req: Request, res: Response) {
  if (rateLimited("webhook-square:" + (req.ip ?? req.socket?.remoteAddress ?? "unknown"),
      positiveIntEnv("WEBHOOK_PER_MINUTE", 300))) {
    return res.status(429).json({ error: "Too many requests" });
  }
  const signatureKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
  const notificationUrl = process.env.SQUARE_WEBHOOK_NOTIFICATION_URL;
  if (!signatureKey || !notificationUrl) {
    return res.status(503).json({ error: "Square webhook not configured" });
  }
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  const signature = req.header("x-square-hmacsha256-signature");
  if (!verifySquareSignature({ rawBody, signature, signatureKey, notificationUrl })) {
    return res.status(401).json({ error: "Invalid signature" });
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ error: "Invalid JSON" });
  }

  try {
    const db = await getDb();
    if (!db) return res.status(503).json({ error: "Database unavailable" });
    const type: string = event.type ?? "";
    const eventId: string | undefined = event.event_id;

    if (await isPaymentsPaused()) {
      const held = await holdSquareEvent(db, event, rawBody);
      if (held === "held") {
        await addReceipt({ kind: "square_webhook", channel: "square", status: "held",
          providerId: eventId, actor: "system", detail: type + " held - payments kill switch ON (payload stored for replay)" }).catch(() => {});
        await notifyOwner("payments", "Square event held by kill switch: " + type,
          "Verified webhook stored; order NOT changed. It will be replayed when you lift the payments kill switch.", "webhook").catch(() => {});
      }
      return res.status(200).json({ received: true, held: true });
    }

    const outcome = await processSquareEvent(db, event);
    if (outcome === "duplicate") return res.status(200).json({ received: true, duplicate: true });
    const deadLetter = isSquareDeadLetterOutcome(outcome);
    await addReceipt({ kind: "square_webhook", channel: "square", status: deadLetter ? "failed" : "sent",
      providerId: eventId, actor: "system",
      detail: type + " " + outcome + (deadLetter ? " - dead-letter stored for owner reconciliation (not marked processed)" : "") }).catch(() => {});
    return res.status(200).json({ received: true, outcome });
  } catch (err) {
    console.error("[Square webhook] error:", safeError(err));
    // Non-2xx so Square retries; nothing was committed (transaction rolled back).
    return res.status(500).json({ error: "Webhook processing failed" });
  }
}

export function registerSquareWebhook(app: Express) {
  app.post("/api/webhooks/square", express.raw({ type: "*/*", limit: "1mb" }), handleSquareWebhook);
}
