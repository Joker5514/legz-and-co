import { describe, expect, it, vi } from "vitest";
import {
  buildSquareDeadLetter,
  deactivateSquarePaymentLinkForOrder,
  isSquareDeadLetterOutcome,
  replayHeldEventBatches,
  resolveCheckoutLinkConflict,
  runCancellationLinkCleanup,
  isDemoCheckoutNoOpSuccess,
  isKnownOrderPaymentLink,
  squareDeadLetterEventId,
  recoveredPaymentDuringCheckout,
  checkoutRestartMustAbort,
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
    const methods: string[] = [];
    const fetchFn = async (url: any, init: any) => {
      methods.push(init.method + " " + String(url));
      if (String(url).includes("/payment-links/")) {
        return init.method === "DELETE"
          ? { ok: true, status: 200, json: async () => ({ id: "pl_7" }) } as Response
          : { ok: true, status: 200, json: async () => ({ payment_link: { id: "pl_7", order_id: "sq_7" } }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ order: { id: "sq_7", state: "OPEN", tenders: [] } }) } as Response;
    };
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: 7, squarePaymentLinkId: "pl_7" },
      "cancelled",
      { env, fetchFn: fetchFn as typeof fetch, addReceiptFn: async (r) => { receipts.push(r); }, notifyOwnerFn: async () => ({}) as any }
    );
    expect(result).toEqual({ outcome: "deactivated", orderId: 7, paymentLinkId: "pl_7", alreadyGone: false });
    // Square state reconciled (link + order GETs) before the DELETE.
    expect(methods.map((m) => m.split(" ")[0])).toEqual(["GET", "GET", "DELETE"]);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ kind: "square_payment_link", status: "sent", providerId: "pl_7", relatedId: 7 });
  });

  it("never deletes a paid order's link (Square DELETE cancels the Square order)", async () => {
    const fetchFn = vi.fn();
    await expect(deactivateSquarePaymentLinkForOrder(
      { id: 7, squarePaymentLinkId: "pl_7" }, "paid", { env, fetchFn: fetchFn as any }
    )).resolves.toEqual({ outcome: "skipped", orderId: 7, paymentLinkId: "pl_7" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("records and owner-notifies failure without throwing", async () => {
    const receipts: any[] = [];
    const notifications: any[] = [];
    const fetchFn = async (url: any, init: any) => {
      if (init.method === "DELETE") return { ok: false, status: 503, json: async () => ({ errors: [{ code: "UNAVAILABLE" }] }) } as Response;
      if (String(url).includes("/payment-links/")) return { ok: true, status: 200, json: async () => ({ payment_link: { id: "pl_8", order_id: "sq_8" } }) } as Response;
      return { ok: true, status: 200, json: async () => ({ order: { id: "sq_8", state: "OPEN", tenders: [] } }) } as Response;
    };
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

  it("never DELETEs when Square shows a completed payment (delayed webhook)", async () => {
    const methods: string[] = [];
    const receipts: any[] = [];
    const notifications: any[] = [];
    const fetchFn = async (url: any, init: any) => {
      methods.push(init.method);
      if (String(url).includes("/payment-links/")) return { ok: true, status: 200, json: async () => ({ payment_link: { id: "pl_9", order_id: "sq_9" } }) } as Response;
      return { ok: true, status: 200, json: async () => ({ order: { id: "sq_9", state: "COMPLETED",
        total_money: { amount: 6400, currency: "USD" },
        tenders: [{ payment_id: "pay_9", amount_money: { amount: 6400, currency: "USD" } }] } }) } as Response;
    };
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: 9, squarePaymentLinkId: "pl_9" }, "cancelled",
      { env, fetchFn: fetchFn as typeof fetch,
        addReceiptFn: async (r) => { receipts.push(r); },
        notifyOwnerFn: async (...args: any[]) => { notifications.push(args); return {} as any; } }
    );
    expect(result).toEqual({ outcome: "skipped", orderId: 9, paymentLinkId: "pl_9", reconciledPaymentId: "pay_9", squarePaid: true });
    expect(methods).toEqual(["GET", "GET"]); // no DELETE
    expect(receipts[0]).toMatchObject({ kind: "square_payment_link", status: "failed" });
    expect(notifications[0][1]).toContain("was paid");
  });

  it("fails safe without DELETE when Square state is unknown/unreachable", async () => {
    const methods: string[] = [];
    const receipts: any[] = [];
    const notifications: any[] = [];
    const fetchFn = async (_url: any, init: any) => {
      methods.push(init.method);
      return { ok: false, status: 503, json: async () => ({ errors: [{ code: "UNAVAILABLE" }] }) } as Response;
    };
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: 10, squarePaymentLinkId: "pl_10" }, "cancelled",
      { env, fetchFn: fetchFn as typeof fetch,
        addReceiptFn: async (r) => { receipts.push(r); },
        notifyOwnerFn: async (...args: any[]) => { notifications.push(args); return {} as any; } }
    );
    expect(result.outcome).toBe("failed");
    expect(methods).toEqual(["GET"]); // lookup failed; DELETE never attempted
    expect(receipts[0]).toMatchObject({ kind: "square_payment_link", status: "failed" });
    expect(notifications).toHaveLength(1);
    // Preflight failure must never direct the owner to blindly delete.
    expect(notifications[0][2]).toContain("Do not delete it manually");
    expect(notifications[0][2]).not.toContain("deactivate it in Square or retry");
  });

  it("flags old-link payment recovery so checkout restart aborts the replacement link", () => {
    expect(recoveredPaymentDuringCheckout(
      { outcome: "skipped", orderId: 9, paymentLinkId: "pl_old", reconciledPaymentId: "pay_9" })).toBe(true);
    // COMPLETED with no tender payment_id still aborts the replacement checkout.
    expect(recoveredPaymentDuringCheckout(
      { outcome: "skipped", orderId: 9, paymentLinkId: "pl_old", squarePaid: true })).toBe(true);
    expect(recoveredPaymentDuringCheckout(
      { outcome: "deactivated", orderId: 9, paymentLinkId: "pl_old" })).toBe(false);
    expect(recoveredPaymentDuringCheckout(
      { outcome: "failed", orderId: 9, paymentLinkId: "pl_old", error: "503" })).toBe(false);
    // Unknown old-link state also aborts: replacement URL is never handed out.
    expect(checkoutRestartMustAbort(
      { outcome: "failed", orderId: 9, paymentLinkId: "pl_old", error: "503" })).toBe(true);
    expect(checkoutRestartMustAbort(
      { outcome: "skipped", orderId: 9, paymentLinkId: "pl_old", squarePaid: true })).toBe(true);
    expect(checkoutRestartMustAbort(
      { outcome: "deactivated", orderId: 9, paymentLinkId: "pl_old" })).toBe(false);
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

describe("concurrent checkout link reuse", () => {
  const link = { paymentLinkId: "pl_shared", checkoutUrl: "https://square.example/pl_shared" };

  it("reuses the shared stored link instead of deactivating it (same-link no-op)", () => {
    expect(resolveCheckoutLinkConflict(
      { id: 9, status: "pending", paymentStatus: "awaiting_payment",
        squarePaymentLinkId: "pl_shared", squareCheckoutUrl: "https://square.example/pl_shared" },
      link
    )).toEqual({ action: "reuse", checkoutUrl: "https://square.example/pl_shared" });
    // Legacy NULL payment status is payable too.
    expect(resolveCheckoutLinkConflict(
      { id: 9, status: "pending", paymentStatus: null, squarePaymentLinkId: "pl_shared" }, link
    )).toEqual({ action: "reuse", checkoutUrl: link.checkoutUrl });
  });

  it("deactivates our link when a different link is stored (superseded)", () => {
    expect(resolveCheckoutLinkConflict(
      { id: 9, status: "pending", paymentStatus: "awaiting_payment", squarePaymentLinkId: "pl_other" },
      link
    )).toEqual({ action: "conflict", deactivateLink: true });
  });

  it("conflicts without deactivating when paid meanwhile; deactivates when cancelled", () => {
    for (const fresh of [
      { id: 9, status: "pending", paymentStatus: "paid", squarePaymentLinkId: "pl_shared" },
      { id: 9, status: "confirmed", paymentStatus: "paid", squarePaymentLinkId: "pl_shared" },
      { id: 9, status: "confirmed", paymentStatus: "partially_refunded", squarePaymentLinkId: "pl_shared" },
    ]) {
      expect(resolveCheckoutLinkConflict(fresh, link))
        .toEqual({ action: "conflict", deactivateLink: false });
    }
    expect(resolveCheckoutLinkConflict(
      { id: 9, status: "cancelled", paymentStatus: "awaiting_payment", squarePaymentLinkId: "pl_shared" }, link
    )).toEqual({ action: "conflict", deactivateLink: true });
  });

  it("never deactivates when the fresh order cannot be read (link may be shared)", () => {
    expect(resolveCheckoutLinkConflict(null, link))
      .toEqual({ action: "conflict", deactivateLink: false });
    expect(resolveCheckoutLinkConflict(undefined, link))
      .toEqual({ action: "conflict", deactivateLink: false });
  });
});

describe("cancellation link cleanup", () => {
  it("still deactivates the pre-transaction link when the fresh read fails", async () => {
    const seen: any[] = [];
    const outcome = await runCancellationLinkCleanup({
      order: { id: 11, squarePaymentLinkId: "pl_11" },
      readFresh: async () => { throw new Error("db read failed"); },
      deactivate: async (target: any, reason: any) => {
        seen.push([target, reason]);
        return { outcome: "deactivated", orderId: target.id, paymentLinkId: target.squarePaymentLinkId };
      },
    });
    expect(outcome).toBe("deactivated");
    expect(seen).toEqual([[{ id: 11, squarePaymentLinkId: "pl_11" }, "cancelled"]]);
  });

  it("prefers the fresh link stored by a concurrent checkout", async () => {
    const seen: any[] = [];
    const outcome = await runCancellationLinkCleanup({
      order: { id: 11, squarePaymentLinkId: "pl_old" },
      readFresh: async () => ({ id: 11, squarePaymentLinkId: "pl_new" }),
      deactivate: async (target: any) => {
        seen.push(target);
        return { outcome: "failed", orderId: target.id, paymentLinkId: target.squarePaymentLinkId, error: "503" };
      },
    });
    // Deactivation failure is reported honestly, never as success.
    expect(outcome).toBe("failed");
    expect(seen).toEqual([{ id: 11, squarePaymentLinkId: "pl_new" }]);
  });

  it("skips deactivation when payment recovery raced the cancellation", async () => {
    let deactivateCalled = false;
    const outcome = await runCancellationLinkCleanup({
      order: { id: 11, squarePaymentLinkId: "pl_11" },
      readFresh: async () => ({ id: 11, squarePaymentLinkId: "pl_11", status: "confirmed", paymentStatus: "paid" }),
      deactivate: async (target: any) => {
        deactivateCalled = true;
        return { outcome: "deactivated", orderId: target.id, paymentLinkId: target.squarePaymentLinkId };
      },
    });
    expect(outcome).toBe("skipped");
    expect(deactivateCalled).toBe(false);
  });

  it("reports failed instead of throwing if deactivation itself throws", async () => {
    await expect(runCancellationLinkCleanup({
      order: { id: 11, squarePaymentLinkId: "pl_11" },
      readFresh: async () => null,
      deactivate: async () => { throw new Error("boom"); },
    })).resolves.toBe("failed");
  });
});

describe("demo checkout no-op and retry link validation", () => {
  it("treats a no-op demo update as success only while pending/payable", () => {
    expect(isDemoCheckoutNoOpSuccess({ status: "pending", paymentStatus: "unpaid" })).toBe(true);
    expect(isDemoCheckoutNoOpSuccess({ status: "pending", paymentStatus: null })).toBe(true);
    expect(isDemoCheckoutNoOpSuccess({ status: "pending", paymentStatus: "awaiting_payment" })).toBe(true);
    expect(isDemoCheckoutNoOpSuccess({ status: "cancelled", paymentStatus: "unpaid" })).toBe(false);
    expect(isDemoCheckoutNoOpSuccess({ status: "confirmed", paymentStatus: "paid" })).toBe(false);
    expect(isDemoCheckoutNoOpSuccess(null)).toBe(false);
  });

  it("trusts only the stored link or IDs in this order's link history", () => {
    expect(isKnownOrderPaymentLink({ targetLinkId: "pl_cur", currentLinkId: "pl_cur", knownLinkIds: [] })).toBe(true);
    expect(isKnownOrderPaymentLink({ targetLinkId: "pl_old", currentLinkId: "pl_cur", knownLinkIds: ["pl_old"] })).toBe(true);
    expect(isKnownOrderPaymentLink({ targetLinkId: "pl_other_order", currentLinkId: "pl_cur", knownLinkIds: ["pl_old"] })).toBe(false);
    expect(isKnownOrderPaymentLink({ targetLinkId: "", currentLinkId: "pl_cur", knownLinkIds: [] })).toBe(false);
    expect(isKnownOrderPaymentLink({ targetLinkId: null, currentLinkId: null, knownLinkIds: [null] })).toBe(false);
  });
});
