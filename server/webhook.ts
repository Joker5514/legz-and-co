import type { Express, Request, Response } from "express";
import express from "express";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { orders, processedWebhookEvents } from "../drizzle/schema";
import { toCents } from "./pricing";
import { verifySquareSignature, squareBaseUrl, SQUARE_VERSION } from "./square";
import { getSettings, addReceipt, notifyOwner } from "./opsStore";
import { paymentsKillSwitchEnv } from "./phase4";

/**
 * Square webhook. Registered BEFORE the JSON body parser so the raw body
 * is available for signature verification. Refuses (503) when the
 * signature key / notification URL are not configured — never accepts
 * unverified events.
 *
 * Maps payment -> internal order via the Square order's reference_id
 * (set to our order id at payment-link creation), falling back to the
 * stored squareOrderId. Marks paid ONLY on COMPLETED payment whose
 * amount/currency match the server-priced order total.
 * Idempotent on event_id via processedWebhookEvents table.
 */
export function registerSquareWebhook(app: Express) {
  app.post(
    "/api/webhooks/square",
    express.raw({ type: "*/*", limit: "1mb" }),
    async (req: Request, res: Response) => {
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

        const eventId: string | undefined = event.event_id;
        if (eventId) {
          const seen = await db
            .select()
            .from(processedWebhookEvents)
            .where(eq(processedWebhookEvents.eventId, eventId))
            .limit(1);
          if (seen.length > 0) return res.status(200).json({ received: true, duplicate: true });
        }

        const type: string = event.type ?? "";
        // Phase 4 kill switch: verify (done above) + record as HELD, do not
        // fulfill/mark paid. Event is NOT marked processed, so it can be
        // reconciled after the owner lifts the switch.
        const settings = await getSettings().catch(() => null);
        if (settings?.paymentsKillSwitch || paymentsKillSwitchEnv()) {
          await addReceipt({ kind: "square_webhook", channel: "square", status: "held",
            providerId: eventId, actor: "system", detail: `${type} held — payments kill switch ON` });
          await notifyOwner("payments", `Square event held by kill switch: ${type}`,
            "Verified webhook recorded as held; order NOT marked paid. Reconcile after lifting the switch.", "webhook");
          return res.status(200).json({ received: true, held: true });
        }
        if (type === "payment.created" || type === "payment.updated") {
          const payment = event.data?.object?.payment;
          if (payment?.status === "COMPLETED" && payment.order_id) {
            const order = await findInternalOrder(db, payment.order_id);
            if (order) {
              const amount = payment.amount_money?.amount;
              const currency = payment.amount_money?.currency;
              if (currency === "USD" && amount === toCents(order.total)) {
                await db
                  .update(orders)
                  .set({
                    status: "confirmed",
                    paymentProvider: "square",
                    paymentStatus: "paid",
                    squarePaymentId: payment.id,
                    squareOrderId: payment.order_id,
                    updatedAt: new Date(),
                  })
                  .where(eq(orders.id, order.id));
              } else {
                console.error(
                  `[Square webhook] amount/currency mismatch for order ${order.id}: got ${amount} ${currency}, expected ${toCents(order.total)} USD — NOT marking paid`
                );
              }
            }
          }
        } else if (type === "refund.updated") {
          const refund = event.data?.object?.refund;
          if (refund?.status === "COMPLETED" && refund.payment_id) {
            const rows = await db
              .select()
              .from(orders)
              .where(eq(orders.squarePaymentId, refund.payment_id))
              .limit(1);
            const order = rows[0];
            if (order) {
              const full = refund.amount_money?.amount === toCents(order.total);
              await db
                .update(orders)
                .set({
                  status: full ? "refunded" : order.status,
                  paymentStatus: full ? "refunded" : "partially_refunded",
                  updatedAt: new Date(),
                })
                .where(eq(orders.id, order.id));
            }
          }
        }

        await addReceipt({ kind: "square_webhook", channel: "square", status: "sent",
          providerId: eventId, actor: "system", detail: `${type} processed` });
        if (eventId) {
          await db
            .insert(processedWebhookEvents)
            .values({ provider: "square", eventId })
            .catch(() => {}); // unique race = already processed
        }
        return res.status(200).json({ received: true });
      } catch (err) {
        console.error("[Square webhook] error:", err);
        return res.status(500).json({ error: "Webhook processing failed" });
      }
    }
  );
}

async function findInternalOrder(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, squareOrderId: string) {
  // Fast path: stored squareOrderId from payment-link creation.
  const bySquareId = await db
    .select()
    .from(orders)
    .where(eq(orders.squareOrderId, squareOrderId))
    .limit(1);
  if (bySquareId[0]) return bySquareId[0];

  // Fallback: fetch Square order, read reference_id (our internal order id).
  const token = process.env.SQUARE_ACCESS_TOKEN;
  if (!token) return null;
  const res = await fetch(`${squareBaseUrl()}/v2/orders/${encodeURIComponent(squareOrderId)}`, {
    headers: { Authorization: `Bearer ${token}`, "Square-Version": SQUARE_VERSION },
  });
  if (!res.ok) return null;
  const data: any = await res.json().catch(() => ({}));
  const ref = data.order?.reference_id;
  const internalId = ref ? parseInt(ref, 10) : NaN;
  if (!Number.isInteger(internalId)) return null;
  const rows = await db.select().from(orders).where(eq(orders.id, internalId)).limit(1);
  return rows[0] ?? null;
}
