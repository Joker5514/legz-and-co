import { History, RotateCcw, CircleAlert, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { KillSwitchCard } from "@/components/legz/KillSwitchCard";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { Reveal } from "@/components/legz/Reveal";
import { aiConfirm, heldEventStatusLabel, paymentsConfirm, pendingHeld } from "@/components/legz/killSwitchCopy";
import { normalizeMode } from "@/components/legz/modes";
import { cn } from "@/lib/utils";

const retryUnlessForbidden = (count: number, err: any) => err?.data?.code !== "FORBIDDEN" && err?.data?.code !== "UNAUTHORIZED" && count < 2;

export function heldStatusMeta(status: string) {
  if (status === "dead_letter") return { label: heldEventStatusLabel(status), icon: CircleAlert, cls: "legz-badge--bad" };
  if (status === "failed") return { label: heldEventStatusLabel(status), icon: CircleAlert, cls: "legz-badge--bad" };
  if (status === "replayed") return { label: heldEventStatusLabel(status), icon: CircleCheck, cls: "legz-badge--ok" };
  return { label: heldEventStatusLabel(status), icon: History, cls: "legz-badge--warn" };
}

const when = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "—");

/** o07: payments + AI kill switches and the held Square events queue. */
export default function KillSwitches() {
  return <OwnerShell><KillSwitchesBody /></OwnerShell>;
}

function KillSwitchesBody() {
  const utils = trpc.useUtils();
  const cc = trpc.ops.commandCenter.useQuery(undefined, { retry: retryUnlessForbidden });
  const held = trpc.payment.heldEvents.useQuery(undefined, { retry: retryUnlessForbidden });
  const refresh = () => { utils.ops.commandCenter.invalidate(); held.refetch(); utils.admin.summary.invalidate(); };
  const update = trpc.ops.updateSettings.useMutation({
    onSuccess: (res: any) => {
      refresh();
      if (res?.replay && "replayed" in res.replay) toast.success("Payments resumed. Replayed " + res.replay.replayed + " held event(s)" + (res.replay.failed ? ", " + res.replay.failed + " failed" : "") + ".");
      else if (res?.replay?.error) toast.error("Payments resumed, but held events were not replayed: " + res.replay.error);
      else toast.success("Saved.");
    },
    onError: (e) => toast.error(e.message),
  });
  const replay = trpc.payment.replayHeldEvents.useMutation({
    onSuccess: (r) => { toast.success("Replayed " + r.replayed + " event(s)" + (r.failed ? ", " + r.failed + " failed" : "") + "."); refresh(); },
    onError: (e) => toast.error(e.message),
  });

  if (cc.isLoading) return <KillSkeleton />;
  if (cc.error || !cc.data) {
    return (
      <div className="legz-page">
        <Header />
        <div className="legz-card"><ErrorState title="Couldn't load the kill switches" body={cc.error?.data?.code === "FORBIDDEN" ? "Owner access required." : "The server didn't answer. Nothing was changed."} onRetry={() => cc.refetch()} retrying={cc.isFetching} /></div>
      </div>
    );
  }
  const d: any = cc.data;
  const s = d.settings;
  const paymentsLive = !d.paymentsPaused;
  const envLocked = d.paymentsPaused && !s.paymentsKillSwitch; // PAYMENTS_KILL_SWITCH set in hosting env
  const events = held.data ?? [];
  const pending = pendingHeld(events);
  const awaiting = d.counts?.awaiting ?? 0;
  const autoChannels = Object.entries(s.modes ?? {}).filter(([, m]) => normalizeMode(m) === "auto").map(([c]) => c);
  const busy = update.isPending || replay.isPending;

  return (
    <div className="legz-page">
      <Header />
      <Reveal i={1} solid>
        <KillSwitchCard level={2} title="Payments" live={paymentsLive} busy={busy}
          description={paymentsLive
            ? "Square checkout accepts orders. Pausing records new checkouts without charging and holds incoming payment events for review."
            : "Checkout records orders without charging. Square events are stored and replay when you resume."}
          heldCount={pending.length}
          lockedReason={envLocked ? "Paused by the hosting environment (PAYMENTS_KILL_SWITCH). Change it there to resume." : undefined}
          toggleLabel={(live) => (live ? "Pause payments" : "Resume payments")}
          confirmToggle={(next) => paymentsConfirm(next, pending.length)}
          onToggle={(next) => update.mutate({ paymentsKillSwitch: !next })}
          onReplay={() => replay.mutate({ confirm: true })} />
      </Reveal>
      <Reveal i={2} solid>
        <KillSwitchCard level={2} title="AI replies" live={!!s.aiEnabled} busy={busy}
          description={s.aiEnabled
            ? <>Each channel follows its own mode (Settings &amp; modes). Pausing stops every AI reply at once.</>
            : <>No AI message leaves on any channel. <span className="legz-num">{awaiting}</span> {awaiting === 1 ? "message is" : "messages are"} waiting for you.</>}
          toggleLabel={(live) => (live ? "Pause AI" : "Resume AI")}
          confirmToggle={(next) => aiConfirm(next, autoChannels)}
          onToggle={(next) => update.mutate({ aiEnabled: next })} />
      </Reveal>

      <Reveal i={3} as="section" className="legz-card" aria-labelledby="held-h">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="held-h" className="legz-h3">Payment events needing attention <span className="legz-num">({pending.length})</span></h2>
          {held.isFetching && !held.isLoading && <span className="legz-faint text-sm">Refreshing…</span>}
        </div>
        <p className="legz-muted text-sm mt-1">Verified Square events held while payments were paused, failed replays, and dead letters that need reconciliation. They replay automatically when you resume; outstanding events can be retried from the Payments card.</p>
        {held.isLoading ? (
          <div className="mt-4 space-y-3" aria-busy="true" aria-label="Loading held events">{[0, 1].map((i) => <div key={i} className="legz-skel h-12" />)}</div>
        ) : held.error ? (
          <ErrorState title="Couldn't load held events" body="Payment state is unchanged." onRetry={() => held.refetch()} retrying={held.isFetching} />
        ) : events.length === 0 ? (
          <EmptyState icon={History} title="No held events" body="Nothing arrived while payments were paused." />
        ) : (
          <>
            <div className="legz-table-wrap mt-4 overflow-x-auto">
              <table className="legz-table">
                <caption className="sr-only">Held Square payment events, oldest first</caption>
                <thead><tr><th scope="col">Event</th><th scope="col">Event ID</th><th scope="col">Status</th><th scope="col">Received</th><th scope="col">Last error</th></tr></thead>
                <tbody>
                  {events.map((e) => { const m = heldStatusMeta(e.status); const I = m.icon; return (
                    <tr key={e.id}>
                      <td className="font-medium">{e.eventType}</td>
                      <td className="legz-faint legz-num" title={e.eventId}>{e.eventId.length > 14 ? e.eventId.slice(0, 12) + "…" : e.eventId}</td>
                      <td><span className={cn("legz-badge", m.cls)}><I className="h-3.5 w-3.5" aria-hidden="true" />{m.label}</span></td>
                      <td className="legz-num">{when(e.createdAt)}</td>
                      <td className="legz-muted">{e.lastError ?? "—"}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
            <ul className="legz-cards mt-4">
              {events.map((e) => { const m = heldStatusMeta(e.status); const I = m.icon; return (
                <li key={e.id} className="legz-card legz-card--raised">
                  <dl className="legz-kv">
                    <dt>Event</dt><dd className="font-medium">{e.eventType}</dd>
                    <dt>Status</dt><dd><span className={cn("legz-badge", m.cls)}><I className="h-3.5 w-3.5" aria-hidden="true" />{m.label}</span></dd>
                    <dt>Received</dt><dd className="legz-num">{when(e.createdAt)}</dd>
                    {e.lastError && <><dt>Error</dt><dd className="legz-muted">{e.lastError}</dd></>}
                  </dl>
                </li>
              ); })}
            </ul>
            {pending.length > 0 && (
              <p className="legz-faint text-sm mt-4 flex items-center gap-2"><RotateCcw className="h-4 w-4" aria-hidden="true" />Replay applies all outstanding events in order, including dead letters; single-event replay isn't available on the server.</p>
            )}
          </>
        )}
      </Reveal>
    </div>
  );
}

function Header() {
  return (
    <Reveal i={0} as="header">
      <p className="legz-eyebrow">Owner</p>
      <h1 className="legz-h1 legz-gradient-text mt-2">Kill switches</h1>
      <p className="legz-muted mt-2">One tap stops money or AI. Each asks you to confirm first.</p>
    </Reveal>
  );
}

function KillSkeleton() {
  return (
    <div className="legz-page" aria-busy="true" aria-label="Loading kill switches">
      <Header />
      <div className="legz-skel h-28" /><div className="legz-skel h-28" /><div className="legz-skel h-56" />
    </div>
  );
}
