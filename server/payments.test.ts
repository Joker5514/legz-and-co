import { describe, expect, it, vi } from "vitest";
import {
  buildSquareDeadLetter,
  deactivateSquarePaymentLinkForOrder,
  isSquareDeadLetterOutcome,
  replayHeldEventBatches,
  squareDeadLetterEventId,
  SQUARE_DEAD_LETTER_STATUS,
} from "./payments";

const env = { SQUARE_ACCESS_TOKEN: "tok", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv;

describe("payment link deactivation service", () => {
  it("skips orders with no payment link", async () => {
    const fetchFn = vi.fn();
    await expect(deactivateSquarePaymentLinkForOrder({ id: 7, squarePaymentLinkId: null }, "paid", { env, fetchFn: fetchFn as any }))
      .resolves.toEqual({ outcome: "skipped", orderId: 7, paymentLinkId: null });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("deactivates and receipts success", async () => {
    const receipts: any[] = [];
    const fetchFn = async () => ({ ok: true, status: 200, json: async () => ({ id: "pl_7" }) }) as Response;
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: 7, squarePaymentLinkId: "pl_7" },
      "paid",
      { env, fetchFn: fetchFn as typeof fetch, addReceiptFn: async (r) => { receipts.push(r); }, notifyOwnerFn: async () => ({}) as any }
    );
    expect(result).toEqual({ outcome: "deactivated", orderId: 7, paymentLinkId: "pl_7", alreadyGone: false });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ kind: "square_payment_link", status: "sent", providerId: "pl_7", relatedId: 7 });
  });

  it("records and owner-notifies failure without throwing", async () => {
    const receipts: any[] = [];
    const notifications: any[] = [];
    const fetchFn = async () => ({ ok: false, status: 503, json: async () => ({ errors: [{ code: "UNAVAILABLE" }] }) }) as Response;
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: 8, squarePaymentLinkId: "pl_8" },
      "cancelled",
      {
        env,
        fetchFn: fetchFn as typeof fetch,
        addReceiptFn: async (r) => { receipts.push(r); },
        notifyOwnerFn: async (...args: any[]) => { notifications.push(args); return {} as any; },
      }
    );
    expect(result.outcome).toBe("failed");
    expect(result.error).toContain("503");
    expect(receipts[0]).toMatchObject({ kind: "square_payment_link", status: "failed", providerId: "pl_8", relatedId: 8 });
    expect(notifications).toHaveLength(1);
    expect(notifications[0][1]).toContain("still live");
    expect(notifications[0][2]).toContain("pl_8");
  });
});

describe("Square dead-letter records", () => {
  it("classifies only mismatch / not-found as dead-letter outcomes", () => {
    expect(isSquareDeadLetterOutcome("amount_mismatch")).toBe(true);
    expect(isSquareDeadLetterOutcome("order_not_found")).toBe(true);
    expect(isSquareDeadLetterOutcome("marked_paid")).toBe(false);
    expect(isSquareDeadLetterOutcome("ignored_state")).toBe(false);
  });

  it("builds an owner-visible dead-letter with structured reason and full payload", () => {
    const event = { event_id: "evt_1", type: "payment.updated", data: { object: { payment: { id: "pay_1" } } } };
    const record = buildSquareDeadLetter(event, "amount_mismatch", {
      orderId: 42, squareOrderId: "sq_1", squarePaymentId: "pay_1",
      expectedCents: 6400, receivedCents: 100, currency: "USD",
    });
    expect(record.status).toBe(SQUARE_DEAD_LETTER_STATUS);
    expect(record.eventId).toBe("evt_1");
    expect(JSON.parse(record.payload)).toEqual(event);
    expect(JSON.parse(record.lastError)).toEqual({
      reason: "amount_mismatch", orderId: 42, squareOrderId: "sq_1", squarePaymentId: "pay_1",
      expectedCents: 6400, receivedCents: 100, currency: "USD",
    });
  });

  it("uses a stable synthetic id when Square omitted event_id", () => {
    const event = { type: "payment.updated", data: { object: { payment: { id: "pay_1" } } } };
    expect(squareDeadLetterEventId(event)).toBe(squareDeadLetterEventId({ ...event }));
    expect(squareDeadLetterEventId(event)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe("held-event replay batches", () => {
  it("progresses past more than one batch of unresolved dead letters", async () => {
    const rows = Array.from({ length: 1205 }, (_, i) => ({ id: i + 1 }));
    const cursors: number[] = [];
    const attempted: number[] = [];

    const result = await replayHeldEventBatches(
      async (afterId, limit) => {
        cursors.push(afterId);
        return rows.filter((row) => row.id > afterId).slice(0, limit);
      },
      async (row) => {
        attempted.push(row.id);
        return row.id <= 1000
          ? { replayed: false, outcome: "order_not_found" as const }
          : { replayed: true, outcome: "marked_paid" as const };
      },
      500
    );

    expect(cursors).toEqual([0, 500, 1000]);
    expect(attempted).toEqual(rows.map((row) => row.id));
    expect(new Set(attempted).size).toBe(rows.length);
    expect(result).toEqual({
      replayed: 205,
      failed: 1000,
      outcomes: { order_not_found: 1000, marked_paid: 205 },
      attempted: 1205,
    });
  });

  it("fails instead of looping when a batch loader does not advance the cursor", async () => {
    await expect(replayHeldEventBatches(
      async () => [{ id: 1 }, { id: 1 }],
      async () => ({ replayed: true }),
      2
    )).rejects.toThrow(/cursor did not advance/);
  });
});
