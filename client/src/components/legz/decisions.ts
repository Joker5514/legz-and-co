/** Builds the Command Center decisions queue from real ops data. Nothing here is invented: empty data gives an empty queue. */
export type DecisionKind = "escalated" | "draft" | "proof" | "queue";
export type Decision = { id: string; kind: DecisionKind; title: string; detail: string; action: string; href: string; primary?: boolean };

type Row = Record<string, any>;
export type OpsLike = { tickets?: Row[]; inbox?: Row[]; posts?: Row[]; production?: Row[] };

const plural = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);

function tally(rows: Row[], key: string): string {
  const m = new Map<string, number>();
  for (const r of rows) { const k = String(r[key] ?? "other"); m.set(k, (m.get(k) ?? 0) + 1); }
  return Array.from(m.entries()).map(([k, v]) => k + " ×" + v).join(", ");
}

export function buildDecisions(d: OpsLike | null | undefined, ticketLimit = 3): Decision[] {
  if (!d) return [];
  const out: Decision[] = [];
  const open = (d.tickets ?? []).filter((t) => t.status === "open" || t.status === "in_progress");
  for (const t of open.slice(0, ticketLimit)) {
    out.push({ id: "t" + t.id, kind: "escalated", title: String(t.subject ?? "Escalation"), detail: String(t.description ?? "").slice(0, 90), action: "Open", href: "#escalations", primary: out.length === 0 });
  }
  if (open.length > ticketLimit) out.push({ id: "t-more", kind: "escalated", title: plural(open.length - ticketLimit, "more escalation", "more escalations"), detail: "Oldest first in Escalations", action: "Open", href: "#escalations" });
  const awaiting = (d.inbox ?? []).filter((m) => m.status === "awaiting_approval");
  if (awaiting.length) out.push({ id: "inbox", kind: "draft", title: plural(awaiting.length, "inbox reply awaiting approval", "inbox replies awaiting approval"), detail: tally(awaiting, "channel"), action: "Approve", href: "#inbox" });
  const posts = (d.posts ?? []).filter((p) => p.status === "pending_approval" || p.status === "draft");
  if (posts.length) out.push({ id: "posts", kind: "draft", title: plural(posts.length, "social post ready", "social posts ready"), detail: tally(posts, "platform"), action: "Review", href: "#social" });
  const proofs = (d.production ?? []).filter((j) => j.stage === "artwork_check");
  if (proofs.length) out.push({ id: "proof", kind: "proof", title: plural(proofs.length, "custom proof needs a print check", "custom proofs need a print check"), detail: proofs.slice(0, 3).map((j) => "Order " + j.orderId).join(", "), action: "Check", href: "#production" });
  const ready = (d.production ?? []).filter((j) => j.stage === "approved");
  if (ready.length) out.push({ id: "queue", kind: "queue", title: plural(ready.length, "order ready to press", "orders ready to press"), detail: "Approved artwork", action: "Queue", href: "#production" });
  return out;
}

/** Number of things that need the owner (each decision row may stand for several items). */
export function decisionCount(d: OpsLike | null | undefined): number {
  if (!d) return 0;
  const open = (d.tickets ?? []).filter((t) => t.status === "open" || t.status === "in_progress").length;
  const awaiting = (d.inbox ?? []).filter((m) => m.status === "awaiting_approval").length;
  const posts = (d.posts ?? []).filter((p) => p.status === "pending_approval" || p.status === "draft").length;
  const prod = (d.production ?? []).filter((j) => j.stage === "artwork_check" || j.stage === "approved").length;
  return open + awaiting + posts + prod;
}

export function greeting(hour: number): string {
  if (hour < 5 || hour >= 18) return "Good evening.";
  if (hour < 12) return "Good morning.";
  return "Good afternoon.";
}

export function needsYouLine(count: number): string {
  if (count <= 0) return "Nothing needs you right now.";
  return (count === 1 ? "1 thing needs" : count + " things need") + " you.";
}

const CHANNEL_LABELS: Record<string, string> = { website: "Website chat", email: "Email", messenger: "Messenger", instagram: "Instagram DM", whatsapp: "WhatsApp", sms: "SMS", tiktok: "TikTok", x: "X", phone: "Phone AI", social: "Social posting" };
export function channelLabel(ch: string): string {
  return CHANNEL_LABELS[ch] ?? (ch ? ch.charAt(0).toUpperCase() + ch.slice(1) : "Channel");
}
