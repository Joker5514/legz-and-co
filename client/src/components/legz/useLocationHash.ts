import { useEffect, useState } from "react";

/** Current location.hash, kept in sync with hashchange and history moves. */
export function useLocationHash(): string {
  const read = () => (typeof window === "undefined" ? "" : window.location.hash);
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const on = () => setHash(read());
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => { window.removeEventListener("hashchange", on); window.removeEventListener("popstate", on); };
  }, []);
  return hash;
}

/** Scrolls to a section id, smoothly unless the owner prefers reduced motion. */
export function scrollToHash(hash: string) {
  if (!hash || typeof document === "undefined") return;
  const el = document.getElementById(hash.replace(/^#/, ""));
  if (!el) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}
