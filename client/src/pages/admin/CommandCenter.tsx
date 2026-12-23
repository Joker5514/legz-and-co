import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowRight, CircleCheck, CirclePause, CirclePlay, Cog, Flag, TriangleAlert } from "lucide-react";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { KillSwitchCard } from "@/components/legz/KillSwitchCard";
import { ModePill } from "@/components/legz/ModePill";
import { ModeSegmented } from "@/components/legz/ModeSegmented";
import { MoneyText } from "@/components/legz/MoneyText";
import { Placeholder } from "@/components/legz/Placeholder";
import { DemoBanner } from "@/components/legz/DemoBanner";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { Reveal } from "@/components/legz/Reveal";
import { Tilt } from "@/components/legz/Tilt";
import { useConfirm } from "@/components/legz/ConfirmDialog";
import { decimalToCents } from "@/components/legz/money";
import { normalizeMode } from "@/components/legz/modes";
import { autoConfirm, paymentsConfirm } from "@/components/legz/killSwitchCopy";
import { buildDecisions, channelLabel, decisionCount, greeting, needsYouLine, type DecisionKind } from "@/components/legz/decisions";
import { scrollToHash, useLocationHash } from "@/components/legz/useLocationHash";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

const CHANNELS = ["website", "email", "messenger", "instagram", "whatsapp", "sms", "tiktok", "x", "phone", "social"];

export default function CommandCenter() {
  return <OwnerShell><CommandCenterBody /></OwnerShell>;
}

function CommandCenterBody() {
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
      else toast.success("Settings saved");
    },
    onError: (e) => toast.error(e.message || "Couldn't save settings"),
  });
  const held = trpc.payment.heldEvents.useQuery(undefined, { retry: retryUnlessForbidden });
  const replayHeld = trpc.payment.replayHeldEvents.useMutation({
    onSuccess: (r) => { toast.success("Replayed " + r.replayed + " event(s)" + (r.failed ? ", " + r.failed + " failed" : "")); held.refetch(); refresh(); },
    onError: (e) => toast.error(e.message),
  });
  const pendingHeld = (held.data ?? []).filter((h) => h.status === "held" || h.status === "failed");
  const toastFail = (e: { message?: string }) => toast.error(e.message || "That change didn't save.");
  const approve = trpc.ops.inboxApprove.useMutation({ onSuccess: () => { refresh(); toast.success("Reply approved"); }, onError: toastFail });
  const dismiss = trpc.ops.inboxDismiss.useMutation({ onSuccess: () => { refresh(); toast.success("Message dismissed"); }, onError: toastFail });
  const ticketUpdate = trpc.ops.ticketUpdate.useMutation({ onSuccess: () => { refresh(); toast.success("Ticket updated"); }, onError: toastFail });
  const generate = trpc.ops.socialGenerate.useMutation({ onSuccess: () => { refresh(); toast.success("Drafts generated"); }, onError: toastFail });
  const socialApprove = trpc.ops.socialApprove.useMutation({ onSuccess: () => { refresh(); toast.success("Post updated"); }, onError: toastFail });
  const publishDue = trpc.ops.socialPublishDue.useMutation({ onSuccess: () => { refresh(); toast.success("Due posts published"); }, onError: toastFail });
  const outreachGenerate = trpc.ops.outreachGenerate.useMutation({ onSuccess: () => { refresh(); toast.success("Outreach drafts generated"); }, onError: toastFail });
  const outreachApprove = trpc.ops.outreachApprove.useMutation({ onSuccess: () => { refresh(); toast.success("Outreach approved"); }, onError: toastFail });
  const outreachDismiss = trpc.ops.outreachDismiss.useMutation({ onSuccess: () => { refresh(); toast.success("Outreach dismissed"); }, onError: toastFail });
  const productionUpdate = trpc.ops.productionUpdate.useMutation({ onSuccess: () => { refresh(); toast.success("Production updated"); }, onError: toastFail });
  const reviewModerate = trpc.ops.reviewModerate.useMutation({ onSuccess: () => { refresh(); toast.success("Review updated"); }, onError: toastFail });
  const [receiptFilter, setReceiptFilter] = useState("");

  const { confirm, dialog } = useConfirm();
  const hash = useLocationHash();
  const hasData = !!data;
  useEffect(() => { if (hasData && hash) scrollToHash(hash); }, [hash, hasData]);

  if (isLoading) return <CommandSkeleton />;
  if (error || !data)
    return (
      <div className="legz-page">
        <header><p className="legz-eyebrow">Owner</p><h1 className="legz-h1 legz-gradient-text mt-2">Command center</h1></header>
        <div className="legz-card">
          <ErrorState title={error?.data?.code === "FORBIDDEN" || error?.data?.code === "UNAUTHORIZED" ? "Owner access required" : "Couldn't load the command center"}
            body={error?.data?.code === "FORBIDDEN" || error?.data?.code === "UNAUTHORIZED" ? "Sign in with a management or super admin account." : "The server didn't answer. Nothing was changed."}
            onRetry={() => utils.ops.commandCenter.invalidate()} />
        </div>
      </div>
    );

  const s = data.settings;
  const decisions = buildDecisions(data as any);
  const need = decisionCount(data as any);
  const now = new Date();
  const toPrint = (data.production ?? []).filter((j: any) => j.stage === "approved" || j.stage === "printing").length;
  const revenueCents = decimalToCents(data.stats.revenueToday as any);
  const envLocked = data.paymentsPaused && !s.paymentsKillSwitch;
  const autoChannels = CHANNELS.filter((c) => normalizeMode(s.modes[c]) === "auto").map(channelLabel);
  const go = (e: React.MouseEvent, h: string) => { e.preventDefault(); if (window.location.hash === h) scrollToHash(h); else window.location.hash = h; };
  return (
    <div className="legz-page">
      {dialog}
      <DemoBanner persistence={data.persistence} paymentMode={data.paymentMode} />
      <Reveal i={0} as="header" className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="legz-eyebrow">Owner</p>
          <h1 className="legz-h1 legz-gradient-text mt-2">{greeting(now.getHours())} {needsYouLine(need)}</h1>
          <p className="legz-muted mt-2 text-sm">
            {now.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · Payments: <b>{data.paymentMode}</b> · Data: <b>{data.persistence}</b>
            {data.persistence === "memory-demo" && <span className="legz-faint"> (demo, resets on restart until DATABASE_URL + migration 0003)</span>}
          </p>
        </div>
        {need > 0 && <a href="#decisions" onClick={(e) => go(e, "#decisions")} className="legz-btn legz-btn--primary">Review {need} {need === 1 ? "decision" : "decisions"}</a>}
      </Reveal>

      <Reveal i={1} solid>
        <KillSwitchCard level={2} title="Payments" live={!data.paymentsPaused} busy={updateSettings.isPending || replayHeld.isPending}
          description={data.paymentsPaused ? "Checkout records orders without charging. Square events are held for replay." : "Square checkout is accepting orders."}
          heldCount={pendingHeld.length}
          lockedReason={envLocked ? "Paused by the hosting environment (PAYMENTS_KILL_SWITCH)." : undefined}
          toggleLabel={(live) => (live ? "Pause payments" : "Resume payments")}
          confirmToggle={(next) => paymentsConfirm(next, pendingHeld.length)}
          onToggle={(next) => updateSettings.mutate({ paymentsKillSwitch: !next })}
          onReplay={() => replayHeld.mutate({ confirm: true })} />
      </Reveal>

      <section aria-label="Today at a glance" className="legz-stats">
        <Reveal i={2} solid><Tilt max={3} className="legz-card legz-stat"><span className="legz-stat__k">Orders today</span><span className="legz-stat__v">{data.stats.ordersToday}</span></Tilt></Reveal>
        <Reveal i={3} solid><Tilt max={3} className="legz-card legz-stat"><span className="legz-stat__k">Revenue today (paid)</span><span className="legz-stat__v"><MoneyText cents={revenueCents} fallback="—" /></span></Tilt></Reveal>
        <Reveal i={4} solid><Tilt max={3} className="legz-card legz-stat"><span className="legz-stat__k">To print</span><span className="legz-stat__v">{toPrint}</span></Tilt></Reveal>
        <Reveal i={5} solid><Tilt max={3} className="legz-card legz-stat"><span className="legz-stat__k">Christmas cutoff</span>
          {/* TODO(owner): holiday order cutoff date */}
          <span><Placeholder>DATE</Placeholder></span></Tilt></Reveal>
      </section>

      <div className="legz-cc-grid">
        <Reveal i={6} as="section" id="decisions" className="legz-card" aria-labelledby="dq-h">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h2 id="dq-h" className="legz-h3">Decisions queue</h2><span className="legz-faint text-sm">escalations first</span></div>
          {decisions.length === 0 ? (
            <EmptyState icon={CircleCheck} title="You're all caught up" body="New escalations, AI drafts, proofs and print-ready orders show up here." />
          ) : (
            <ul className="legz-list legz-list--stack mt-3">
              {decisions.map((q) => (
                <li key={q.id}>
                  <DecisionChip kind={q.kind} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{q.title}</p>
                    {q.detail && <p className="legz-muted text-sm truncate">{q.detail}</p>}
                  </div>
                  <a href={q.href} onClick={(e) => go(e, q.href)} className={cn("legz-btn legz-btn--sm", q.primary ? "legz-btn--primary" : "legz-btn--secondary")}>{q.action}<span className="sr-only">: {q.title}</span></a>
                </li>
              ))}
            </ul>
          )}
        </Reveal>
        <div className="flex flex-col gap-4">
          <Reveal i={7} as="section" className="legz-card" aria-labelledby="am-h">
            <h2 id="am-h" className="legz-h3">Automation modes</h2>
            {!s.aiEnabled && <p className="mt-2"><span className="legz-badge legz-badge--bad"><CirclePause className="h-3.5 w-3.5" aria-hidden="true" />AI PAUSED</span> <span className="legz-muted text-sm">Every channel is silent.</span></p>}
            <ul className="legz-list legz-modes mt-2">
              {CHANNELS.map((ch) => <li key={ch}><span>{channelLabel(ch)}</span><ModePill mode={s.modes[ch]} /></li>)}
            </ul>
            <a href="#modes" onClick={(e) => go(e, "#modes")} className="legz-link text-sm inline-flex items-center gap-1 min-h-11">Change modes <ArrowRight className="h-4 w-4" aria-hidden="true" /></a>
          </Reveal>
          <Reveal i={8} as="section" className="legz-card" aria-labelledby="ib-h">
            <h2 id="ib-h" className="legz-h3">Inbox</h2>
            <p className="legz-muted text-sm mt-1"><span className="legz-num">{data.counts.awaiting}</span> drafts · <span className="legz-num">{data.counts.escalations}</span> escalations · <span className="legz-num">{data.inbox.length}</span> recent messages</p>
            <a href="#inbox" onClick={(e) => go(e, "#inbox")} className="legz-btn legz-btn--ghost legz-btn--sm mt-3">Open inbox</a>
          </Reveal>
        </div>
      </div>

      <section id="modes" className="legz-card" aria-labelledby="modes-h">
        <h2 id="modes-h" className="legz-h3">Settings &amp; modes</h2>
        <p className="legz-muted text-sm mt-1">OFF: AI stays silent. DRAFT: AI writes, you approve (default, safest). AUTO: AI answers within guardrails; escalations still come to you. Switching to AUTO asks first.</p>
        <p className="text-sm mt-2">AI replies: {s.aiEnabled
          ? <span className="legz-badge legz-badge--ok"><CirclePlay className="h-3.5 w-3.5" aria-hidden="true" />LIVE</span>
          : <span className="legz-badge legz-badge--bad"><CirclePause className="h-3.5 w-3.5" aria-hidden="true" />PAUSED</span>}{" "}
          <Link href="/admin/kill-switches" className="legz-btn legz-btn--ghost legz-btn--sm ml-2">Kill switches</Link></p>
        <ul className="legz-list legz-list--stack mt-3">
          {CHANNELS.map((ch) => (
            <li key={ch} className="justify-between">
              <span className="font-medium">{channelLabel(ch)}</span>
              <ModeSegmented label={channelLabel(ch) + " mode"} value={s.modes[ch]} disabled={updateSettings.isPending}
                confirmAuto={() => confirm(autoConfirm(channelLabel(ch)))}
                onChange={(m) => updateSettings.mutate({ modes: { [ch]: m } })} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3 mt-4 items-end text-sm">
          <div className="legz-input"><label htmlFor="bh-start">Business hours from</label><input className="legz-field w-28" defaultValue={s.businessHours.start} id="bh-start" /></div>
          <div className="legz-input"><label htmlFor="bh-end">to</label><input className="legz-field w-28" defaultValue={s.businessHours.end} id="bh-end" /></div>
          <span className="legz-muted pb-3">{s.businessHours.timezone}</span>
          <button type="button" className="legz-btn legz-btn--secondary legz-btn--sm" onClick={() => updateSettings.mutate({ businessHours: {
            start: (document.getElementById("bh-start") as HTMLInputElement).value,
            end: (document.getElementById("bh-end") as HTMLInputElement).value,
            timezone: s.businessHours.timezone } })}>Save hours</button>
        </div>
        {autoChannels.length > 0 && <p className="legz-faint text-sm mt-3">On AUTO now: {autoChannels.join(", ")}.</p>}
      </section>

      <div className="legz-ops space-y-6">
        <h2 className="legz-eyebrow pt-4">Operations</h2>
        <Card className="p-4 whitespace-pre-wrap"><h2 className="legz-h3 mb-2">Daily digest</h2>{data.digest}</Card>
      <Card className="p-4">
        <h2 className="legz-h3 mb-1">Plug-in connections</h2>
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
      <Card id="inbox" className="p-4">
        <h2 className="legz-h3 mb-3">Unified inbox</h2>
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
        <Card id="escalations" className="p-4">
          <h2 className="legz-h3 mb-3">Escalations &amp; tickets</h2>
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
          <h2 className="legz-h3 mb-3">Recent calls</h2>
          {data.calls.length === 0 && <p className="text-muted-foreground">No calls yet. Connect a Twilio number to /api/voice/incoming (see docs/ai-operations.md).</p>}
          {data.calls.map((c: any) => (
            <div key={c.id} className="border rounded-lg p-3 mb-2 text-sm">
              <div><b>{c.fromNumber ?? "Unknown"}</b> · {c.outcome ?? ""} · {c.intent ?? ""}</div>
              <div className="text-muted-foreground whitespace-pre-wrap">{String(c.transcript ?? c.summary ?? "").slice(0, 300)}</div>
            </div>
          ))}
        </Card>
      </div>

      <Card id="social" className="p-4">
        <h2 className="legz-h3 mb-3">Social posts</h2>
        <div className="flex flex-wrap gap-2 mb-3">
          <Input className="flex-1 min-w-52" aria-label="Topic (e.g. New custom tee drop)" placeholder="Topic (e.g. New custom tee drop)" value={topic} onChange={(e) => setTopic(e.target.value)} />
          <Input className="w-52" aria-label="Product name (optional)" placeholder="Product name (optional)" value={productName} onChange={(e) => setProductName(e.target.value)} />
          <Input className="w-64" aria-label="Public image/video URL (optional)" placeholder="Public image/video URL (optional)" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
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
        <h2 className="legz-h3 mb-1">Outbound receipts</h2>
        <p className="text-sm text-muted-foreground mb-3">Append-only log of every outbound post, reply, SMS/email, call outcome, and Square checkout/refund/webhook. Statuses are never faked — not_connected means no credentials yet.</p>
        <Input className="w-72 mb-3" aria-label="Filter by channel/status/kind…" placeholder="Filter by channel/status/kind…" value={receiptFilter}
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
        <Card id="production" className="p-4">
          <h2 className="legz-h3 mb-1">Production queue</h2>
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
          <h2 className="legz-h3 mb-1">Legwork drafts</h2>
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
        <h2 className="legz-h3 mb-1">Reviews moderation</h2>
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
    </div>
  );
}

function DecisionChip({ kind }: { kind: DecisionKind }) {
  if (kind === "draft") return <ModePill mode="draft" className="shrink-0" />;
  const m = kind === "escalated" ? { cls: "legz-badge--bad", icon: Flag, label: "ESCALATED" }
    : kind === "proof" ? { cls: "legz-badge--warn", icon: TriangleAlert, label: "PROOF" }
    : { cls: "legz-badge--info", icon: Cog, label: "QUEUE" };
  const I = m.icon;
  return <span className={cn("legz-badge shrink-0", m.cls)}><I className="h-3.5 w-3.5" aria-hidden="true" />{m.label}</span>;
}

function CommandSkeleton() {
  return (
    <div className="legz-page" aria-busy="true" aria-label="Loading command center">
      <header><p className="legz-eyebrow">Owner</p><h1 className="legz-h1 legz-gradient-text mt-2">Command center</h1></header>
      <div className="legz-skel h-24" />
      <div className="legz-stats">{[0, 1, 2, 3].map((i) => <div key={i} className="legz-skel h-24" />)}</div>
      <div className="legz-cc-grid"><div className="legz-skel h-72" /><div className="legz-skel h-72" /></div>
    </div>
  );
}
