import { useState } from "react";
import { CirclePause, CirclePlay, History } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  description?: React.ReactNode;
  live: boolean;
  /** Events held while paused (payment.heldEvents). */
  heldCount?: number;
  onToggle?: (nextLive: boolean) => void;
  /** Runs only after the owner confirms in the dialog. */
  onReplay?: () => void;
  busy?: boolean;
};

/**
 * LIVE (solid green border, play icon, word) or PAUSED (red hatched dashed
 * border, pause icon, word). Replaying held events always asks first.
 */
export function KillSwitchCard({ title, description, live, heldCount = 0, onToggle, onReplay, busy }: Props) {
  const [confirming, setConfirming] = useState(false);
  const Icon = live ? CirclePlay : CirclePause;
  return (
    <section className={cn("legz-kill", live ? "legz-kill--live" : "legz-kill--paused")} data-state={live ? "live" : "paused"} aria-label={title}>
      <div className="flex flex-col gap-2 min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="legz-h3">{title}</h3>
          <span className={cn("legz-badge legz-badge--lg", live ? "legz-badge--ok" : "legz-badge--bad")}>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {live ? "LIVE" : "PAUSED"}
          </span>
        </div>
        {description && <p className="legz-muted text-sm">{description}</p>}
        {heldCount > 0 && (
          <p className="text-sm legz-muted flex items-center gap-2">
            <History className="h-4 w-4" aria-hidden="true" />
            <span className="legz-num">{heldCount}</span> held {heldCount === 1 ? "event" : "events"} waiting
          </p>
        )}
      </div>
      <div className="flex gap-3 flex-wrap">
        {onReplay && heldCount > 0 && (
          <button type="button" className="legz-btn legz-btn--secondary legz-btn--sm" disabled={busy} onClick={() => setConfirming(true)}>
            Replay held events…
          </button>
        )}
        {onToggle && (
          <button type="button" className={cn("legz-btn legz-btn--sm", live ? "legz-btn--danger" : "legz-btn--secondary")} disabled={busy} onClick={() => onToggle(!live)}>
            {live ? "Pause" : "Go live"}
          </button>
        )}
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replay {heldCount} held {heldCount === 1 ? "event" : "events"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Held events are processed now, in order. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => onReplay?.()}>Replay now</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export default KillSwitchCard;
