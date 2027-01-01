import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { badgeLabel, badgeText, isNavActive, navCounts, OWNER_NAV, TECH_NAV, MORE_NAV, splitHref } from "./adminNav";
import { aiConfirm, autoConfirm, heldEventStatusLabel, paymentsConfirm, pendingHeld, PAUSED_SHOPPER_MESSAGE } from "./killSwitchCopy";
import { buildDecisions, channelLabel, decisionCount, greeting, needsYouLine } from "./decisions";
import { centsToInput, parseRefundAmount, pendingRefundCents } from "./refund";
import { cancelOrderConfirmBody, canCancelOrder, ORDER_TABS, rowAction, tabCount } from "./orderTabs";
import { KillSwitchCard } from "./KillSwitchCard";

const text = (html: string) => html.replace(/<[^>]+>/g, "");

describe("admin nav", () => {
  it("has plain-English simple nav for Heather, tech nav separate for Randy", () => {
    expect(OWNER_NAV.map((i) => i.label)).toEqual(["Your store", "Orders", "Products & prices", "Sell in person", "Switch my store", "Store look", "Modules & plug-ins", "Messages"]);
    expect(OWNER_NAV.filter((i) => i.tab).length).toBe(4); // + "More" = 5 tabs
    expect(TECH_NAV.map((i) => i.key)).toEqual(["command", "escalations", "social", "modes", "kill"]);
    // Modules/blog are owner work (OFF/DRAFT); exactly one nav entry, no Developer duplicate.
    expect([...OWNER_NAV, ...TECH_NAV].filter((i) => i.href === "/admin/modules").length).toBe(1);
    expect(MORE_NAV.filter((i) => i.demo)).toEqual([]);
  });
  it("marks exactly one item active, hash sections included", () => {
    const active = (path: string, hash = "") => [...OWNER_NAV, ...TECH_NAV].filter((i) => isNavActive(i.href, path, hash)).map((i) => i.key);
    expect(active("/admin/command-center")).toEqual(["command"]);
    expect(active("/admin/command-center", "#inbox")).toEqual(["inbox"]);
    expect(active("/admin/command-center", "#decisions")).toEqual(["command"]);
    expect(active("/admin/orders")).toEqual(["orders"]);
    expect(active("/admin/kill-switches")).toEqual(["kill"]);
    expect(active("/admin/modules")).toEqual(["modules"]);
    expect(active("/owner/sell")).toEqual(["sell"]);
    expect(active("/products")).toEqual([]);
  });
  it("splits hrefs", () => {
    expect(splitHref("/a#b")).toEqual({ path: "/a", hash: "#b" });
    expect(splitHref("/a")).toEqual({ path: "/a", hash: "" });
  });
  it("builds badge counts from real data only", () => {
    expect(navCounts(null, null)).toEqual({ orders: undefined, inbox: undefined, escalations: undefined, social: undefined });
    expect(navCounts({ counts: { awaiting: 3, escalations: 0, postsAwaiting: 2 } }, { awaitingFulfilment: 4 })).toEqual({ orders: 4, inbox: 3, escalations: undefined, social: 2 });
    expect(navCounts({ counts: { awaiting: -1, escalations: NaN as any } }, undefined).inbox).toBeUndefined();
  });
  it("formats badges and gives them a spoken label", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(undefined)).toBeNull();
    expect(badgeText(7)).toBe("7");
    expect(badgeText(140)).toBe("99+");
    expect(badgeLabel("orders", 4)).toBe("4 to fulfil");
    expect(badgeLabel("inbox", 0)).toBeNull();
  });
});

describe("kill switch copy", () => {
  it("pausing payments quotes the server's shopper message and names the held events", () => {
    const c = paymentsConfirm(false);
    expect(c.tone).toBe("danger");
    expect(c.confirmLabel).toBe("Yes, pause payments");
    expect(c.body.join(" ")).toContain(PAUSED_SHOPPER_MESSAGE);
    expect(c.body.join(" ")).toMatch(/stored, not applied/);
  });
  it("resuming payments says how many held events replay", () => {
    expect(paymentsConfirm(true, 2).body.join(" ")).toContain("2 payment events needing attention replay automatically");
    expect(paymentsConfirm(true, 1).body.join(" ")).toContain("1 payment event needing attention replays");
    expect(paymentsConfirm(true, 0).body.join(" ")).toContain("No payment events");
  });
  it("resuming AI names every AUTO channel", () => {
    expect(aiConfirm(true, ["Website chat", "SMS"]).body.join(" ")).toContain("Website chat, SMS");
    expect(aiConfirm(true, []).body.join(" ")).toContain("No channel is set to AUTO");
    expect(aiConfirm(false).tone).toBe("danger");
    expect(autoConfirm("Email").title).toBe("Switch Email to AUTO?");
  });
  it("treats held, failed, and dead-letter events as pending, never replayed history", () => {
    expect(pendingHeld([{ status: "held" }, { status: "failed" }, { status: "dead_letter" }, { status: "replayed" }]).length).toBe(3);
    expect(pendingHeld([{ status: "dead_letter" }]).length).toBe(1);
    expect(pendingHeld(undefined)).toEqual([]);
    expect(heldEventStatusLabel("dead_letter")).toBe("Dead letter — needs reconciliation");
    expect(heldEventStatusLabel("held")).toBe("Held");
  });
});

describe("KillSwitchCard", () => {
  it("shows state as word + icon + shape and the owner's button label", () => {
    const live = renderToStaticMarkup(<KillSwitchCard title="Payments" live onToggle={() => {}} toggleLabel={(l) => (l ? "Pause payments" : "Resume payments")} />);
    expect(text(live)).toContain("LIVE");
    expect(text(live)).toContain("Pause payments");
    expect(live).toContain('data-state="live"');
    expect(live).toContain("legz-switch--on");
    const paused = renderToStaticMarkup(<KillSwitchCard title="Payments" live={false} heldCount={2} onToggle={() => {}} onReplay={() => {}} lockedReason="Paused by env" />);
    expect(text(paused)).toContain("PAUSED");
    expect(paused).toContain("legz-kill--paused");
    expect(text(paused)).toContain("2 payment events needing attention");
    expect(text(paused)).toContain("Paused by env");
    const deadLetterOnly = renderToStaticMarkup(<KillSwitchCard title="Payments" live heldCount={pendingHeld([{ status: "dead_letter" }]).length} onToggle={() => {}} onReplay={() => {}} />);
    expect(text(deadLetterOnly)).toContain("1 payment event needing attention");
    expect(text(deadLetterOnly)).toContain("Replay payment events");
  });
});

describe("decisions queue", () => {
  const data = {
    tickets: [{ id: 1, status: "open", subject: "Refund request", description: "Print cracked" }, { id: 2, status: "resolved", subject: "Old" }],
    inbox: [{ status: "awaiting_approval", channel: "sms" }, { status: "awaiting_approval", channel: "sms" }, { status: "awaiting_approval", channel: "email" }, { status: "resolved", channel: "sms" }],
    posts: [{ status: "pending_approval", platform: "facebook" }, { status: "published", platform: "x" }],
    production: [{ stage: "artwork_check", orderId: 9 }, { stage: "approved", orderId: 10 }, { stage: "printing", orderId: 11 }],
  };
  it("builds rows from real data, escalations first", () => {
    const q = buildDecisions(data);
    expect(q.map((d) => d.kind)).toEqual(["escalated", "draft", "draft", "proof", "queue"]);
    expect(q[0]).toMatchObject({ title: "Refund request", action: "Open", primary: true, href: "#escalations" });
    expect(q[1].title).toBe("3 inbox replies awaiting approval");
    expect(q[1].detail).toBe("sms ×2, email ×1");
    expect(q[2].title).toBe("1 social post ready");
  });
  it("collapses extra escalations and returns nothing for no data", () => {
    const many = { tickets: [1, 2, 3, 4, 5].map((id) => ({ id, status: "open", subject: "T" + id })) };
    const q = buildDecisions(many);
    expect(q.length).toBe(4);
    expect(q[3].title).toBe("2 more escalations");
    expect(buildDecisions(null)).toEqual([]);
    expect(buildDecisions({})).toEqual([]);
  });
  it("counts items and writes the headline", () => {
    expect(decisionCount(data)).toBe(1 + 3 + 1 + 2);
    expect(needsYouLine(0)).toBe("Nothing needs you right now.");
    expect(needsYouLine(1)).toBe("1 thing needs you.");
    expect(needsYouLine(5)).toBe("5 things need you.");
    expect(greeting(8)).toBe("Good morning.");
    expect(greeting(14)).toBe("Good afternoon.");
    expect(greeting(21)).toBe("Good evening.");
    expect(greeting(2)).toBe("Good evening.");
  });
  it("labels channels", () => {
    expect(channelLabel("sms")).toBe("SMS");
    expect(channelLabel("website")).toBe("Website chat");
    expect(channelLabel("newthing")).toBe("Newthing");
  });
});

describe("refund amount", () => {
  it("defaults to the full remainder", () => {
    expect(parseRefundAmount("", 2550)).toEqual({ ok: true, cents: 2550, full: true });
    expect(parseRefundAmount("25.50", 2550)).toEqual({ ok: true, cents: 2550, full: true });
  });
  it("parses dollars to integer cents without floats", () => {
    expect(parseRefundAmount("$12.5", 5000)).toEqual({ ok: true, cents: 1250, full: false });
    expect(parseRefundAmount("0.29", 5000)).toEqual({ ok: true, cents: 29, full: false });
    expect(parseRefundAmount(".07", 5000)).toEqual({ ok: true, cents: 7, full: false });
    expect(parseRefundAmount("1,000", 200000)).toEqual({ ok: true, cents: 100000, full: false });
  });
  it("rejects bad, zero and over-remainder amounts", () => {
    expect(parseRefundAmount("abc", 5000).ok).toBe(false);
    expect(parseRefundAmount("1.234", 5000).ok).toBe(false);
    expect(parseRefundAmount("-3", 5000).ok).toBe(false);
    expect(parseRefundAmount("0", 5000).ok).toBe(false);
    expect(parseRefundAmount("50.01", 5000)).toEqual({ ok: false, error: "That's more than the refundable remainder." });
    expect(parseRefundAmount("", 0).ok).toBe(false);
  });
  it("sums pending refunds and prefills input text", () => {
    expect(pendingRefundCents([{ status: "pending", amountCents: 500 }, { status: "completed", amountCents: 900 }, { status: "pending", amountCents: 250 }])).toBe(750);
    expect(pendingRefundCents(null)).toBe(0);
    expect(centsToInput(1250)).toBe("12.50");
    expect(centsToInput(7)).toBe("0.07");
    expect(centsToInput(-1)).toBe("");
  });
});

describe("order tabs", () => {
  it("maps tabs to server filters and counts status tabs only", () => {
    expect(ORDER_TABS.find((t) => t.key === "needs")).toMatchObject({ status: "confirmed" });
    expect(ORDER_TABS.find((t) => t.key === "awaiting")).toMatchObject({ paymentStatus: "awaiting_payment" });
    expect(tabCount(ORDER_TABS[1], { confirmed: 4 })).toBe(4);
    expect(tabCount(ORDER_TABS[1], { confirmed: 0 })).toBeNull();
    expect(tabCount(ORDER_TABS[2], { confirmed: 4 })).toBeNull();
    expect(tabCount(ORDER_TABS[0], null)).toBeNull();
  });
  it("labels the next step", () => {
    expect(rowAction({ status: "confirmed", paymentStatus: "paid" })).toEqual({ label: "Start", primary: true });
    expect(rowAction({ status: "processing", paymentStatus: "paid" }).label).toBe("Ship");
    expect(rowAction({ status: "shipped", paymentStatus: "paid" }).label).toBe("Mark delivered");
    expect(rowAction({ status: "delivered", paymentStatus: "partially_refunded" }).label).toBe("Refund rest");
    expect(rowAction({ status: "pending", paymentStatus: "awaiting_payment" }).label).toBe("View");
  });
  it("offers cancel for every backend-cancellable unpaid state", () => {
    expect(canCancelOrder({ status: "pending", paymentStatus: null })).toBe(true);
    expect(canCancelOrder({ status: "pending", paymentStatus: "unpaid" })).toBe(true);
    expect(canCancelOrder({ status: "pending", paymentStatus: "awaiting_payment" })).toBe(true);
    expect(canCancelOrder({ status: "confirmed", paymentStatus: "awaiting_payment" })).toBe(true);
    expect(canCancelOrder({ status: "processing", paymentStatus: null })).toBe(true);
    expect(canCancelOrder({ status: "shipped", paymentStatus: "awaiting_payment" })).toBe(false);
    expect(canCancelOrder({ status: "delivered", paymentStatus: "unpaid" })).toBe(false);
    expect(canCancelOrder({ status: "cancelled", paymentStatus: "unpaid" })).toBe(false);
    expect(canCancelOrder({ status: "pending", paymentStatus: "paid" })).toBe(false);
    expect(canCancelOrder({ status: "pending", paymentStatus: "partially_refunded" })).toBe(false);
    const awaitingCopy = cancelOrderConfirmBody({ paymentStatus: "awaiting_payment" }).join(" ");
    expect(awaitingCopy).toContain("payment link deactivated");
    // Late Square payment can restore the order: copy must not promise otherwise.
    expect(awaitingCopy).toContain("already took payment");
    expect(awaitingCopy).toContain("paid/confirmed");
    expect(awaitingCopy).not.toContain("No payment was taken");
    expect(awaitingCopy).not.toContain("can't be reopened");
    expect(cancelOrderConfirmBody({ paymentStatus: null }).join(" ")).not.toContain("payment link");
  });
});
