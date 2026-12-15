import { useCallback, useLayoutEffect, useRef, useState } from "react";
import * as AD from "@radix-ui/react-alert-dialog";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ConfirmCopy } from "./killSwitchCopy";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  copy: ConfirmCopy | null;
  onConfirm: () => void;
  busy?: boolean;
  children?: React.ReactNode;
};

/**
 * Owner-critical confirm step (kill switches, AUTO, refunds). Radix AlertDialog:
 * focus is trapped, Esc cancels, and Cancel gets initial focus so Enter never
 * confirms by accident.
 */
export function ConfirmDialog({ open, onOpenChange, copy, onConfirm, busy, children }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  // No Radix Trigger here, so remember what had focus and give it back on close.
  useLayoutEffect(() => { if (open && typeof document !== "undefined") returnTo.current = document.activeElement as HTMLElement | null; }, [open]);
  if (!copy) return null;
  const danger = copy.tone === "danger";
  const Icon = danger ? AlertTriangle : ShieldCheck;
  return (
    <AD.Root open={open} onOpenChange={onOpenChange}>
      <AD.Portal>
        <AD.Overlay className="legz-dialog__overlay" />
        <AD.Content
          className={cn("legz-scope legz-dialog", danger ? "legz-dialog--danger" : "legz-dialog--primary")}
          onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
          onCloseAutoFocus={(e) => { const el = returnTo.current; if (el && el.isConnected) { e.preventDefault(); el.focus(); } }}
        >
          <div className="flex items-start gap-3">
            <span className="legz-dialog__icon" aria-hidden="true"><Icon className="h-5 w-5" /></span>
            <AD.Title className="legz-h3">{copy.title}</AD.Title>
          </div>
          <AD.Description asChild>
            <div className="legz-muted text-sm space-y-2 mt-3">
              {copy.body.map((line) => <p key={line}>{line}</p>)}
            </div>
          </AD.Description>
          {children}
          <div className="legz-dialog__actions">
            <button type="button" className={cn("legz-btn legz-btn--sm", danger ? "legz-btn--danger" : "legz-btn--primary")} disabled={busy}
              onClick={() => { onConfirm(); onOpenChange(false); }}>
              {busy ? "Working…" : copy.confirmLabel}
            </button>
            <AD.Cancel ref={cancelRef} className="legz-btn legz-btn--ghost legz-btn--sm">Cancel</AD.Cancel>
          </div>
        </AD.Content>
      </AD.Portal>
    </AD.Root>
  );
}

/** Promise-style confirm, e.g. for ModeSegmented's confirmAuto. */
export function useConfirm() {
  const [copy, setCopy] = useState<ConfirmCopy | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const confirm = useCallback((c: ConfirmCopy) => new Promise<boolean>((resolve) => { resolver.current?.(false); resolver.current = resolve; setCopy(c); }), []);
  const settle = (ok: boolean) => { resolver.current?.(ok); resolver.current = null; };
  const dialog = (
    <ConfirmDialog open={!!copy} copy={copy}
      onOpenChange={(o) => { if (!o) { settle(false); setCopy(null); } }}
      onConfirm={() => settle(true)} />
  );
  return { confirm, dialog };
}

export default ConfirmDialog;
