import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BRAND } from "@shared/brand";

const CHANNELS = ["website", "email", "messenger", "instagram", "whatsapp", "sms", "tiktok", "x", "phone", "social"];
const MODES = ["off", "draft", "auto"] as const;

export default function CommandCenter() {
  const utils = trpc.useUtils();
  const { data, isLoading, error } = trpc.ops.commandCenter.useQuery();
  const [topic, setTopic] = useState("");
  const [productName, setProductName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const refresh = () => utils.ops.commandCenter.invalidate();
  const updateSettings = trpc.ops.updateSettings.useMutation({ onSuccess: refresh });
  const approve = trpc.ops.inboxApprove.useMutation({ onSuccess: refresh });
  const dismiss = trpc.ops.inboxDismiss.useMutation({ onSuccess: refresh });
  const ticketUpdate = trpc.ops.ticketUpdate.useMutation({ onSuccess: refresh });
  const generate = trpc.ops.socialGenerate.useMutation({ onSuccess: refresh });
  const socialApprove = trpc.ops.socialApprove.useMutation({ onSuccess: refresh });
  const publishDue = trpc.ops.socialPublishDue.useMutation({ onSuccess: refresh });

  if (isLoading) return <div className="p-8">Loading command center…</div>;
  if (error || !data)
    return <div className="p-8">Owner access required. Sign in with a management/super admin account. ({error?.message})</div>;

  const s = data.settings;
  return (
    <div className="min-h-screen bg-background p-4 md:p-8 space-y-6 max-w-6xl mx-auto">
      <header className="flex flex-wrap items-center gap-4">
        <img src={BRAND.logoLight} alt="" className="h-14 w-auto" />
        <div>
          <h1 className="text-3xl font-bold">{BRAND.name} — Owner Command Center</h1>
          <p className="text-muted-foreground">
            Payments: <b>{data.paymentMode}</b> · Data: <b>{data.persistence}</b>
            {data.persistence === "memory-demo" && " (demo — resets on restart until DATABASE_URL + migration 0003)"}
          </p>
        </div>
        <Button variant={s.aiEnabled ? "destructive" : "default"} className="ml-auto"
          onClick={() => updateSettings.mutate({ aiEnabled: !s.aiEnabled })}>
          AI kill switch: {s.aiEnabled ? "ON — tap to stop AI" : "OFF — tap to enable AI"}
        </Button>
      </header>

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
    </div>
  );
}
