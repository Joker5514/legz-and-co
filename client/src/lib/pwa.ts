import { useEffect, useState } from "react";

/**
 * PWA install + service-worker registration.
 * The service worker (client/public/sw.js) never caches /api/*.
 * Registration is skipped in dev and inside Capacitor (native shell serves
 * bundled assets; a SW there only causes stale-shell bugs).
 */
export function isNativeShell(): boolean {
  const cap = (globalThis as any)?.Capacitor;
  return !!cap?.isNativePlatform?.();
}

export function registerServiceWorker(): void {
  if (typeof window === "undefined") return;
  if (!(import.meta as any)?.env?.PROD) return;
  if (isNativeShell()) return;
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* installability is progressive enhancement; never break the store */
    });
  });
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as any)?.standalone === true ||
    isNativeShell()
  );
}

/** Captures beforeinstallprompt so the UI can offer a real Install button. */
export function useInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(() => isStandaloneDisplay());

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferred) return "unavailable";
    await deferred.prompt();
    const choice = await deferred.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    setDeferred(null);
    if (choice.outcome === "accepted") setInstalled(true);
    return choice.outcome;
  };

  return {
    canInstall: !!deferred && !installed,
    installed,
    promptInstall,
    /** iOS Safari has no beforeinstallprompt: show Add-to-Home-Screen steps. */
    iosManual: !installed && !deferred && isIosSafari(),
  };
}

export function isIosSafari(ua?: string): boolean {
  const agent = ua ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return /iphone|ipad|ipod/i.test(agent) && /safari/i.test(agent) && !/crios|fxios|edgios/i.test(agent);
}
