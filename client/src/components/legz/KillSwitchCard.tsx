import { useEffect, useRef, useState } from "react";
import { CirclePause, CirclePlay, History } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "./ConfirmDialog";
import type { ConfirmCopy } from "./killSwitchCopy";

type Props = {
  title: string;
  description?: React.ReactNode;
  live: boolean;
  /** Events held while paused (payment.heldEvents). */
  heldCount?: number;
  onToggle?: (nextLive: boolean) => void;
  /** Consequence copy shown before onToggle runs. Owner-critical switches always pass this. */
  confirmToggle?: (nextLive: boolean) => ConfirmCopy;
  /** Button text, e.g. "Pause payments" / "Resume AI". Defaults to Pause / Go live. */
  toggleLabel?: (live: boolean) => string;
  /** Runs only after the owner confirms in the dialog. */
  onReplay?: () => void;
  /** Why the switch can't be flipped here (e.g. forced by hosting env). */
  lockedReason?: string;
  busy?: boolean;
  /** Heading level for the title (h2 on the Kill switches page, h3 inside a section). */
  level?: 2 | 3;
  className?: string;
};

/**
 * LIVE (solid green border, play icon, word, knob right) or PAUSED (red
 * hatched dashed border, pause icon, word, knob left). Flipping the switch and
 * replaying held events both ask first.
 */
export function KillSwitchCard({ title, description, live, heldCount = 0, onToggle, confirmToggle, toggleLabel, onReplay, lockedReason, busy, level = 3, className }: Props) {
  const [replaying, setReplaying] = useState(false);
  const [pending, setPending] = useState<ConfirmCopy | null>(null);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) {
      setPending(null);
      setReplaying(false);
    }
    wasBusy.current = !!busy;
  }, [busy]);
  const Icon = live ? CirclePlay : CirclePause;
  const H = level === 2 ? "h2" : "h3";
  const state = live ? "LIVE" : "PAUSED";
  const flip = () => {
    if (!onToggle) return;
    if (confirmToggle) setPending(confirmToggle(!live));
    else onToggle(!live);
  };
  const label = toggleLabel ? toggleLabel(live) : live ? "Pause" : "Go live";
  return (
    <section className={cn("legz-kill", live ? "legz-kill--live" : "legz-kill--paused", className)} data-state={live ? "live" : "paused"} aria-label={title + ": " + state}>
      <div className="flex items-start gap-4 min-w-0">
        <span className={cn("legz-switch", live && "legz-switch--on")} aria-hidden="true"><span className="legz-switch__knob" /></span>
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <H className="legz-h3">{title}</H>
            <span className={cn("legz-badge legz-badge--lg", live ? "legz-badge--ok" : "legz-badge--bad")}>
              <Icon className="h-4 w-4" aria-hidden="true" />
              {state}
            </span>
          </div>
          {description && <div className="legz-muted text-sm">{description}</div>}
          {heldCount > 0 && (
            <p className="text-sm legz-muted flex items-center gap-2">
              <History className="h-4 w-4" aria-hidden="true" />
              <span><span className="legz-num">{heldCount}</span> held {heldCount === 1 ? "event" : "events"} waiting</span>
            </p>
          )}
          {lockedReason && <p className="text-sm legz-faint">{lockedReason}</p>}
        </div>
      </div>
      <div className="flex gap-3 flex-wrap shrink-0">
        {onReplay && heldCount > 0 && (
          <button type="button" className="legz-btn legz-btn--secondary legz-btn--sm" disabled={busy || !live} onClick={() => setReplaying(true)}
            title={live ? undefined : "Resume first; held events replay automatically when you do"}>
            Replay held events…
          </button>
        )}
        {onToggle && (
          <button type="button" className={cn("legz-btn legz-btn--sm", live ? "legz-btn--danger" : "legz-btn--primary")} disabled={busy || !!lockedReason} onClick={flip}>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        )}
      </div>
      <ConfirmDialog open={!!pending} copy={pending} busy={busy}
        onOpenChange={(o) => { if (!o) setPending(null); }}
        onConfirm={() => onToggle?.(!live)} />
      <ConfirmDialog open={replaying} busy={busy}
        copy={{ title: "Replay " + heldCount + " held " + (heldCount === 1 ? "event" : "events") + "?", body: ["Held Square events are applied now, in order, through the same checks as a live webhook. This can't be undone."], confirmLabel: "Replay now", tone: "primary" }}
        onOpenChange={setReplaying}
        onConfirm={() => onReplay?.()} />
    </section>
  );
}

export default KillSwitchCard;
