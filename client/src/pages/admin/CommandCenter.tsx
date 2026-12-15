import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BRAND } from "@shared/brand";
import { toast } from "sonner";

const CHANNELS = ["website", "email", "messenger", "instagram", "whatsapp", "sms", "tiktok", "x", "phone", "social"];
const MODES = ["off", "draft", "auto"] as const;

export default function CommandCenter() {
  const utils = trpc.useUtils();
  // L3: a FORBIDDEN answer is final - don't retry it into an endless "Loading…".
  // Transient failures (network, 5xx) still get a few retries.
  const retryUnlessForbidden = (count: number, err: any) => err?.data?.code !== "FORBIDDEN" && err?.data?.code !== "UNAUTHORIZED" && count < 3;
  const { data, isLoading, error } = trpc.ops.commandCenter.useQuery(undefined, { retry: retryUnlessForbidden });
  const [topic, setTopic] = useState("");
  const [productName, setProductName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const refresh = () => utils.ops.commandCenter.invalidate();
  const updateSettings = trpc.ops.updateSettings.useMutation({
    onSuccess: (res: any) => {
      refresh(); held.refetch();
      // C1: lifting the kill switch replays stored Square events - tell the owner what happened.
      if (res?.replay && "replayed" in res.replay) toast.success("Replayed " + res.replay.replayed + " held payment event(s)" + (res.replay.failed ? ", " + res.replay.failed + " failed" : ""));
      else if (res?.replay?.error) toast.error("Held payment events were not replayed: " + res.replay.error);
    },
  });
  const held = trpc.payment.heldEvents.useQuery(undefined, { retry: retryUnlessForbidden });
  const replayHeld = trpc.payment.replayHeldEvents.useMutation({
    onSuccess: (r) => { toast.success("Replayed " + r.replayed + " event(s)" + (r.failed ? ", " + r.failed + " failed" : "")); held.refetch(); refresh(); },
    onError: (e) => toast.error(e.message),
  });
  const pendingHeld = (held.data ?? []).filter((h) => h.status === "held" || h.status === "failed");
  const approve = trpc.ops.inboxApprove.useMutation({ onSuccess: refresh });
  const dismiss = trpc.ops.inboxDismiss.useMutation({ onSuccess: refresh });
  const ticketUpdate = trpc.ops.ticketUpdate.useMutation({ onSuccess: refresh });
  const generate = trpc.ops.socialGenerate.useMutation({ onSuccess: refresh });
  const socialApprove = trpc.ops.socialApprove.useMutation({ onSuccess: refresh });
  const publishDue = trpc.ops.socialPublishDue.useMutation({ onSuccess: refresh });
  const outreachGenerate = trpc.ops.outreachGenerate.useMutation({ onSuccess: refresh });
  const outreachApprove = trpc.ops.outreachApprove.useMutation({ onSuccess: refresh });
  const outreachDismiss = trpc.ops.outreachDismiss.useMutation({ onSuccess: refresh });
  const productionUpdate = trpc.ops.productionUpdate.useMutation({ onSuccess: refresh });
  const reviewModerate = trpc.ops.reviewModerate.useMutation({ onSuccess: refresh });
  const [receiptFilter, setReceiptFilter] = useState("");

  if (isLoading) return <div className="p-8">Loading command center…</div>;
  if (error || !data)
    return <div className="p-8">Owner access required. Sign in with a management/super admin account. ({error?.message})</div>;

  const s = data.settings;
  return (
    <div className="min-h-screen bg-background p-4 md:p-8 space-y-6 max-w-6xl mx-auto">
      <header className="flex flex-wrap items-center gap-4">
        <img src={BRAND.logoDark} alt="" className="h-14 w-auto" />
        <div>
          <h1 className="text-3xl font-bold">{BRAND.name} — Owner Command Center</h1>
          <p className="text-muted-foreground">
            Payments: <b>{data.paymentMode}</b> · Data: <b>{data.persistence}</b>
            {data.persistence === "memory-demo" && " (demo — resets on restart until DATABASE_URL + migration 0003)"}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant={s.aiEnabled ? "destructive" : "default"}
            onClick={() => updateSettings.mutate({ aiEnabled: !s.aiEnabled })}>
            AI kill switch: {s.aiEnabled ? "ON — tap to stop AI" : "OFF — tap to enable AI"}
          </Button>
          <Button variant={data.paymentsPaused ? "destructive" : "outline"}
            onClick={() => updateSettings.mutate({ paymentsKillSwitch: !s.paymentsKillSwitch })}>
            💳 Payments kill switch: {data.paymentsPaused ? "PAUSED — tap to resume" : "live/demo normal — tap to pause"}
          </Button>
        </div>
      </header>

      {pendingHeld.length > 0 && (
        <Card className="p-4 border-amber-400/60" role="status">
          <h2 className="font-semibold mb-1">Held payment events: {pendingHeld.length}</h2>
          <p className="text-sm text-muted-foreground mb-2">Square events received while payments were paused. They replay automatically when you resume payments; failed ones can be retried here.</p>
          <Button className="min-h-11" variant="outline" disabled={data.paymentsPaused || replayHeld.isPending}
            onClick={() => replayHeld.mutate({ confirm: true })}>
            {data.paymentsPaused ? "Resume payments to replay" : "Replay held events now"}
          </Button>
        </Card>
      )}

      <Card className="p-4 whitespace-pre-wrap"><h2 className="font-semibold mb-2">📋 Daily digest</h2>{data.digest}</Card>

      <div className="grid md:grid-cols-4 gap-4">
        {[
          ["Orders today", data.stats.ordersToday],
          ["Revenue today (paid)", `$${data.stats.revenueToday}`],
          ["Escalations", data.counts.escalations],
          ["Drafts awaiting you", data.counts.awaiting + data.counts.postsAwaiting],
        ].map(([label, value]) => (
          <Card key={label} className="p-4"><div className="text-sm text-muted-foreground">{label}</div><div className="text-3xl font-bold">{value}</div></Card>
        ))}
      </div>

      <Card className="p-4">
        <h2 className="font-semibold mb-1">🔌 Plug-in connections</h2>
        <p className="text-sm text-muted-foreground mb-3">Company accounts don't exist yet — every slot stays open and harmless. Create the account, plug its credentials into hosting env, and it just works. Nothing posts or replies until connected AND you approve (DRAFT default).</p>
        <div className="grid md:grid-cols-2 gap-2">
          {(data.connections ?? []).map((c: any) => (
            <div key={c.id} className="border rounded-lg px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="font-medium">{c.label}</span>
                <span className="text-xs font-semibold">{c.status === "connected" ? "✅ connected" : c.status === "manual" ? "✋ manual upload" : "🔌 ready to plug in"}</span>
              </div>
              <p className="text-sm text-muted-foreground">{c.createFirst}</p>
              {c.suggestedHandle && <p className="text-xs text-muted-foreground">Claim: {c.suggestedHandle} (availability unverified)</p>}
              {c.missingEnv?.length > 0 && <p className="text-xs text-muted-foreground">Waiting on env: {c.missingEnv.join(", ")}</p>}
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold mb-1">🤖 Automation modes</h2>
        <p className="text-sm text-muted-foreground mb-3">OFF = AI silent · DRAFT = AI writes, you one-tap approve (default, safest) · AUTO = AI answers within guardrails, escalations still come to you.</p>
        <div className="grid md:grid-cols-2 gap-2">
          {CHANNELS.map((ch) => (
            <div key={ch} className="flex items-center justify-between border rounded-lg px-3 py-2">
              <span className="capitalize font-medium">{ch}</span>
              <div className="flex gap-1">
                {MODES.map((m) => (
                  <Button key={m} size="sm" variant={s.modes[ch] === m ? "default" : "outline"}
                    onClick={() => updateSettings.mutate({ modes: { [ch]: m } })}>{m}</Button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-3 items-center text-sm">
          <span>Business hours</span>
          <Input className="w-24" defaultValue={s.businessHours.start} id="bh-start" />
          <span>to</span>
          <Input className="w-24" defaultValue={s.businessHours.end} id="bh-end" />
          <span>{s.businessHours.timezone}</span>
          <Button size="sm" onClick={() => updateSettings.mutate({ businessHours: {
            start: (document.getElementById("bh-start") as HTMLInputElement).value,
            end: (document.getElementById("bh-end") as HTMLInputElement).value,
            timezone: s.businessHours.timezone } })}>Save hours</Button>
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold mb-3">📥 Unified inbox</h2>
        {data.inbox.length === 0 && <p className="text-muted-foreground">No messages yet. Website chat, Messenger, Instagram, WhatsApp, SMS, and email land here once connected.</p>}
        <div className="space-y-3">
          {data.inbox.slice(0, 30).map((m: any) => (
            <div key={m.id} className="border rounded-lg p-3">
              <div className="text-xs text-muted-foreground capitalize">{m.channel} · {m.status} · {m.intent ?? ""} · {new Date(m.createdAt).toLocaleString()}</div>
              <div className="mt-1"><b>Customer:</b> {m.body}</div>
              {m.aiReply && <div className="mt-1 text-sm"><b>AI reply:</b> {m.aiReply}</div>}
              {(m.status === "awaiting_approval" || m.status === "escalated" || m.status === "queued_not_connected") && (
                <div className="flex gap-2 mt-2">
                  <Button size="sm" onClick={() => approve.mutate({ id: m.id })}>Approve &amp; send</Button>
                  <Button size="sm" variant="outline" onClick={() => dismiss.mutate({ id: m.id })}>Dismiss</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-4">
          <h2 className="font-semibold mb-3">🎫 Escalations &amp; tickets</h2>
          {data.tickets.length === 0 && <p className="text-muted-foreground">None. Complaints, refunds, and human requests land here.</p>}
          {data.tickets.slice(0, 20).map((t: any) => (
            <div key={t.id} className="border rounded-lg p-3 mb-2">
              <div className="font-medium">{t.subject}</div>
              <div className="text-sm text-muted-foreground whitespace-pre-wrap">{String(t.description ?? "").slice(0, 300)}</div>
              <div className="flex gap-2 mt-2 items-center text-sm"><span>Status: {t.status}</span>
                {t.status !== "resolved" && <Button size="sm" variant="outline" onClick={() => ticketUpdate.mutate({ id: t.id, status: "resolved" })}>Resolve</Button>}
              </div>
            </div>
          ))}
        </Card>
        <Card className="p-4">
          <h2 className="font-semibold mb-3">📞 Recent calls</h2>
          {data.calls.length === 0 && <p className="text-muted-foreground">No calls yet. Connect a Twilio number to /api/voice/incoming (see docs/ai-operations.md).</p>}
          {data.calls.map((c: any) => (
            <div key={c.id} className="border rounded-lg p-3 mb-2 text-sm">
              <div><b>{c.fromNumber ?? "Unknown"}</b> · {c.outcome ?? ""} · {c.intent ?? ""}</div>
              <div className="text-muted-foreground whitespace-pre-wrap">{String(c.transcript ?? c.summary ?? "").slice(0, 300)}</div>
            </div>
          ))}
        </Card>
      </div>

      <Card className="p-4">
        <h2 className="font-semibold mb-3">📣 Social posts</h2>
        <div className="flex flex-wrap gap-2 mb-3">
          <Input className="flex-1 min-w-52" placeholder="Topic (e.g. New custom tee drop)" value={topic} onChange={(e) => setTopic(e.target.value)} />
          <Input className="w-52" placeholder="Product name (optional)" value={productName} onChange={(e) => setProductName(e.target.value)} />
          <Input className="w-64" placeholder="Public image/video URL (optional)" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
          <Button disabled={!topic || generate.isPending}
            onClick={() => generate.mutate({ topic, productName: productName || undefined, imageUrl: imageUrl || undefined })}>
            Generate drafts for all platforms
          </Button>
          <Button variant="outline" onClick={() => publishDue.mutate()}>Publish due approved</Button>
        </div>
        {data.posts.length === 0 && <p className="text-muted-foreground">No posts yet. Generate drafts above — nothing posts publicly until you approve (DRAFT mode) and the platform is connected.</p>}
        <div className="space-y-2">
          {data.posts.slice(0, 30).map((p: any) => (
            <div key={p.id} className="border rounded-lg p-3 text-sm">
              <div className="text-xs text-muted-foreground capitalize">{p.platform} · {p.status}{p.errorMessage ? ` · ${p.errorMessage}` : ""}</div>
              <div className="whitespace-pre-wrap">{p.content} {p.hashtags}</div>
              {(p.status === "pending_approval" || p.status === "draft" || p.status === "approved" || p.status === "scheduled") && (
                <div className="flex gap-2 mt-2">
                  <Button size="sm" variant="outline" onClick={() => socialApprove.mutate({ id: p.id, publishNow: false })}>Approve</Button>
                  <Button size="sm" onClick={() => socialApprove.mutate({ id: p.id, publishNow: true })}>Approve &amp; publish now</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold mb-1">🧾 Outbound receipts</h2>
        <p className="text-sm text-muted-foreground mb-3">Append-only log of every outbound post, reply, SMS/email, call outcome, and Square checkout/refund/webhook. Statuses are never faked — not_connected means no credentials yet.</p>
        <Input className="w-72 mb-3" placeholder="Filter by channel/status/kind…" value={receiptFilter}
          onChange={(e) => setReceiptFilter(e.target.value)} />
        {(data.receipts ?? []).filter((r: any) => !receiptFilter ||
          `${r.channel} ${r.status} ${r.kind}`.toLowerCase().includes(receiptFilter.toLowerCase()))
          .slice(0, 40).map((r: any) => (
          <div key={r.id} className="border rounded-lg p-2 mb-1 text-sm flex flex-wrap gap-2">
            <span className="font-medium">{r.kind}</span><span>{r.channel}</span>
            <span className="font-semibold">{r.status}</span>
            <span className="text-muted-foreground">{r.target ?? ""} {r.providerId ? `· ${r.providerId}` : ""} · {r.actor} · {new Date(r.createdAt).toLocaleString()}</span>
            {r.detail && <span className="text-muted-foreground">{r.detail}</span>}
          </div>
        ))}
        {(data.receipts ?? []).length === 0 && <p className="text-muted-foreground">No outbound actions yet.</p>}
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-4">
          <h2 className="font-semibold mb-1">🏭 Production queue</h2>
          <p className="text-sm text-muted-foreground mb-3">received → artwork check → approved → printing → QC → shipped. Printing is blocked until artwork resolution/transparency/placement + garment pulled are checked.</p>
          {(data.production ?? []).length === 0 && <p className="text-muted-foreground">No paid/confirmed orders in production yet.</p>}
          {(data.production ?? []).slice(0, 20).map((j: any) => {
            const c = j.checklist ?? { artworkResolutionOk: false, transparencyOk: false, placementOk: false, garmentPulled: false };
            const toggle = (key: string) => productionUpdate.mutate({ orderId: j.orderId, checklist: { ...c, [key]: !c[key] } });
            return (
              <div key={j.orderId} className="border rounded-lg p-3 mb-2 text-sm">
                <div className="font-medium">Order {j.orderNumber ?? `#${j.orderId}`} · stage: {j.stage}</div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {[["artworkResolutionOk", "Resolution"], ["transparencyOk", "Transparency"], ["placementOk", "Placement"], ["garmentPulled", "Garment pulled"]].map(([k, label]) => (
                    <Button key={k} size="sm" variant={c[k] ? "default" : "outline"} onClick={() => toggle(k)}>
                      {c[k] ? "✓ " : ""}{label}
                    </Button>
                  ))}
                  {j.stage !== "shipped" && (
                    <Button size="sm" onClick={() => productionUpdate.mutate({ orderId: j.orderId, checklist: c, advance: true })}>
                      Advance stage
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {(data.lowStock ?? []).length > 0 && (
            <div className="mt-3 text-sm"><b>⚠️ Low stock:</b>
              {(data.lowStock as any[]).map((v, i) => <div key={i}>{v.productName} — {v.variantName}: {v.stock} left</div>)}
            </div>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="font-semibold mb-1">✉️ Legwork drafts</h2>
          <p className="text-sm text-muted-foreground mb-3">Abandoned-cart recovery, post-delivery review requests (link to /reviews), and FAQ drafts from resolved escalations. Draft-approve only; opt-outs are honored and blocked sends are receipted.</p>
          <Button size="sm" className="mb-3" disabled={outreachGenerate.isPending}
            onClick={() => outreachGenerate.mutate()}>Generate cart + review drafts</Button>
          {(data.outreach ?? []).filter((o: any) => o.status === "pending_approval").length === 0 &&
            <p className="text-muted-foreground">No drafts awaiting approval.</p>}
          {(data.outreach ?? []).slice(0, 20).map((o: any) => (
            <div key={o.id} className="border rounded-lg p-3 mb-2 text-sm">
              <div className="text-xs text-muted-foreground">{o.kind} · {o.channel} · {o.status} {o.contact ? `· ${o.contact}` : ""}</div>
              <div className="whitespace-pre-wrap mt-1">{String(o.body).slice(0, 400)}</div>
              {o.status === "pending_approval" && (
                <div className="flex gap-2 mt-2">
                  <Button size="sm" onClick={() => outreachApprove.mutate({ id: o.id })}>Approve{ o.kind === "kb_faq" ? " & publish FAQ" : " & send"}</Button>
                  <Button size="sm" variant="outline" onClick={() => outreachDismiss.mutate({ id: o.id })}>Dismiss</Button>
                </div>
              )}
            </div>
          ))}
          {(data.optOuts ?? []).length > 0 && (
            <p className="text-xs text-muted-foreground mt-2">Opt-outs on record: {(data.optOuts as any[]).filter((o) => o.optedOut).length}</p>
          )}
        </Card>
      </div>

      <Card className="p-4">
        <h2 className="font-semibold mb-1">⭐ Reviews moderation</h2>
        <p className="text-sm text-muted-foreground mb-3">
          Public page: <a className="underline" href="/reviews">/reviews</a>
          {data.reviewSummary?.count ? ` · ${data.reviewSummary.average} average from ${data.reviewSummary.count} approved` : " · no approved reviews yet (empty state shows honestly)"}.
          Only verified delivered orders can submit; nothing publishes without your approval.
        </p>
        {(data.reviews ?? []).length === 0 && <p className="text-muted-foreground">No reviews submitted yet.</p>}
        {(data.reviews ?? []).slice(0, 30).map((r: any) => (
          <div key={r.id} className="border rounded-lg p-3 mb-2 text-sm">
            <div><b>{"★".repeat(r.rating)}</b> {r.title ?? ""} · {r.status}{r.featured ? " · featured" : ""}{r.flags ? ` · ⚠️ ${r.flags}` : ""}</div>
            <div className="whitespace-pre-wrap mt-1">{r.body}</div>
            <div className="text-muted-foreground">{r.displayName ?? "Verified customer"}{r.productName ? ` · ${r.productName}` : ""}</div>
            <div className="flex gap-2 mt-2">
              {r.status !== "approved" && <Button size="sm" onClick={() => reviewModerate.mutate({ id: r.id, action: "approve" })}>Approve</Button>}
              {r.status !== "rejected" && <Button size="sm" variant="outline" onClick={() => reviewModerate.mutate({ id: r.id, action: "reject" })}>Reject</Button>}
              {!r.featured
                ? <Button size="sm" variant="outline" onClick={() => reviewModerate.mutate({ id: r.id, action: "feature" })}>Feature</Button>
                : <Button size="sm" variant="outline" onClick={() => reviewModerate.mutate({ id: r.id, action: "unfeature" })}>Unfeature</Button>}
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
