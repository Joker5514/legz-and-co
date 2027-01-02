import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND } from "@shared/brand";
import { getLoginUrl } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { Loader2, Sparkles, RefreshCw, Shirt, X } from "lucide-react";
import { handoffPath, saveHandoff } from "@/lib/designHandoff";
import { useBrandLogo } from "@/components/legz/AppearanceProvider";

type Design = { designUrl: string; style: string; prompt: string; demo?: boolean };
type Msg =
  | { from: "you" | "ai"; text: string }
  | { from: "ai"; text: string; designs: Design[] };

const STYLES = ["premium gold", "minimalist", "bold", "vintage", "modern"];

/**
 * Customer design chat box (Randy, Dec 12 2026): describe a design in text,
 * get a generated picture back, regenerate / variations, then apply it to a
 * garment in the customizer. Wired to designGeneration (auth + daily cap).
 * If image generation isn't connected, shows an honest demo state with a
 * clearly-labeled client-side preview mock — never fakes AI output.
 */
export default function DesignChat() {
  const logoSrc = useBrandLogo();
  const [open, setOpen] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [input, setInput] = useState("");
  const [style, setStyle] = useState("premium gold");
  const [lastPrompt, setLastPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([
    {
      from: "ai",
      text: "Describe the design you want — like “a diamond crown over gold brush letters that say Mobile Made” — and I'll generate a picture for your shirt.",
    },
  ]);
  const [, navigate] = useLocation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = () => { setOpen(false); window.dispatchEvent(new CustomEvent("legz-float-close", { detail: "design" })); setTimeout(() => triggerRef.current?.focus(), 50); };
  useEffect(() => {
    if (open) {
      window.dispatchEvent(new CustomEvent("legz-float-open", { detail: "design" }));
      inputRef.current?.focus();
    }
  }, [open]);
  useEffect(() => {
    const onOther = (e: Event) => { if ((e as CustomEvent).detail !== "design") { setOpen(false); setSuppressed(true); } };
    const onClose = (e: Event) => { if ((e as CustomEvent).detail !== "design") setSuppressed(false); };
    window.addEventListener("legz-float-open", onOther);
    window.addEventListener("legz-float-close", onClose);
    return () => { window.removeEventListener("legz-float-open", onOther); window.removeEventListener("legz-float-close", onClose); };
  }, []);
  const { isAuthenticated } = useAuth();
  const status = trpc.designGeneration.status.useQuery(undefined, {
    enabled: open && isAuthenticated,
    retry: false,
  });
  const generate = trpc.designGeneration.generateDesign.useMutation();
  const variations = trpc.designGeneration.generateDesignVariations.useMutation();

  const demoMock = (prompt: string): Design => ({
    // Clearly-labeled placeholder preview (SVG data URI), NOT AI output.
    designUrl:
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#111"/><text x="50%" y="42%" fill="#d4af37" font-family="Georgia" font-size="30" text-anchor="middle">DEMO PREVIEW</text><text x="50%" y="54%" fill="#f5efe2" font-family="Georgia" font-size="20" text-anchor="middle">${prompt
          .slice(0, 42)
          .replace(/[<>&"]/g, "")}</text><text x="50%" y="64%" fill="#999" font-size="15" text-anchor="middle">AI image generation not connected yet</text></svg>`
      ),
    style,
    prompt,
    demo: true,
  });

  const run = async (prompt: string, mode: "one" | "variations") => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setLastPrompt(prompt);
    setMsgs((m) => [...m, { from: "you", text: prompt }]);
    setInput("");
    try {
      if (!isAuthenticated) {
        setMsgs((m) => [
          ...m,
          { from: "ai", text: "Sign in first so your designs save to your account — then describe it again and I'll generate it." },
        ]);
        return;
      }
      if (status.data && !status.data.configured) {
        setMsgs((m) => [
          ...m,
          {
            from: "ai",
            text: "AI image generation isn't connected yet (owner: plug in the image key). Here's a labeled demo preview of your idea so you can see the layout:",
            designs: [demoMock(prompt)],
          },
        ]);
        return;
      }
      if (mode === "variations") {
        const r = await variations.mutateAsync({ prompt, count: 3, style });
        setMsgs((m) => [
          ...m,
          {
            from: "ai",
            text: "Here are three takes — pick one to put on a garment, or tell me what to change.",
            designs: r.variations.map((v) => ({ designUrl: v.designUrl || "", style: v.style, prompt: v.prompt })),
          },
        ]);
      } else {
        const r = await generate.mutateAsync({ prompt, style, colorScheme: "black and gold" });
        setMsgs((m) => [
          ...m,
          {
            from: "ai",
            text: "Here's your design. Want variations, a redo, or shall we put it on a shirt?",
            designs: [{ designUrl: r.designUrl || "", style: r.style, prompt: r.prompt }],
          },
        ]);
      }
    } catch (e: any) {
      const msg = String(e?.message || "");
      setMsgs((m) => [
        ...m,
        {
          from: "ai",
          text: msg.includes("limit")
            ? "You've hit today's design limit — come back tomorrow, or message us and we'll help."
            : "Generation hiccuped — that usually means the image service isn't connected yet. Try again, or describe it to us in chat and we'll make it for you.",
          designs: [demoMock(prompt)],
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const applyToGarment = (d: Design) => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent("legz-float-close", { detail: "design" }));
    const handoff = { designUrl: d.designUrl, prompt: d.prompt, style: d.style };
    saveHandoff(handoff);
    navigate(handoffPath("/customize", handoff));
  };

  if (suppressed && !open) return null;
  if (!open)
    return (
      <Button
        ref={triggerRef}
        data-legz-float
        aria-haspopup="dialog"
        aria-expanded={false}
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-4 z-50 min-h-11 rounded-full shadow-[0_8px_30px_rgba(212,175,55,0.35)] min-[560px]:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))]"
        onClick={() => setOpen(true)}
        aria-label="Design with AI chat"
      >
        <Sparkles className="w-4 h-4" /> Design with AI
      </Button>
    );

  return (
    <div data-legz-float role="dialog" aria-modal="false" aria-label="Design with AI"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-4 z-50 flex max-h-[calc(100dvh-5.5rem)] w-[calc(100vw-2rem)] max-w-md flex-col overflow-hidden rounded-2xl border border-gold/30 bg-background shadow-[0_20px_60px_rgba(0,0,0,0.7)]">
      <div className="flex items-center justify-between px-4 py-3 border-b premium-hero sparkle-field">
        <div className="flex items-center gap-2">
          <img src={logoSrc} alt="" className="h-9 w-auto" />
          <div>
            <div className="font-semibold text-sm text-gold-gradient">Design Studio</div>
            <div className="text-xs text-muted-foreground">Describe it. We generate the picture.</div>
          </div>
        </div>
        <Button variant="ghost" size="sm" className="min-h-11 min-w-11" onClick={close} aria-label="Close design chat">
          <X className="w-4 h-4" />
        </Button>
      </div>

      {status.data && !status.data.configured && (
        <div
          role="note"
          className="px-4 py-2 text-sm font-semibold text-center bg-gold/15 text-gold-bright border-b border-gold/30"
        >
          Demo preview only — AI image generation is not connected yet. Nothing here is a real generated design.
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3" aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={m.from === "you" ? "text-right" : "text-left"}>
            <span
              className={`inline-block rounded-2xl px-3 py-2 text-sm ${
                m.from === "you" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
              }`}
            >
              {m.text}
            </span>
            {"designs" in m && m.designs && (
              <div className="grid grid-cols-1 gap-3 mt-2">
                {m.designs.map((d, j) => (
                  <div key={j} className="rounded-xl overflow-hidden border border-gold/25 bg-black">
                    <img src={d.designUrl} alt={d.demo ? `Demo preview (not AI-generated): ${d.prompt}` : `Generated design: ${d.prompt}`} className="w-full aspect-square object-contain bg-black" />
                    <div className="flex gap-2 p-2">
                      <Button size="sm" className="flex-1 min-h-11" onClick={() => applyToGarment(d)}>
                        <Shirt className="w-4 h-4" /> Put on a garment
                      </Button>
                      <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => run(d.prompt, "one")}>
                        <RefreshCw className="w-4 h-4" /> Redo
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Generating your picture…
          </div>
        )}
      </div>

      <div className="px-3 pt-2 flex flex-wrap gap-1.5">
        {STYLES.map((s) => (
          <button
            key={s}
            onClick={() => setStyle(s)}
            className={`text-xs rounded-full px-2.5 py-1 border ${
              style === s ? "border-gold text-gold-bright bg-accent" : "border-border text-muted-foreground"
            }`}
          >
            {s}
          </button>
        ))}
        {lastPrompt && (
          <button
            type="button"
            onClick={() => run(lastPrompt, "variations")}
            disabled={busy}
            className="min-h-11 text-xs rounded-full px-3 py-1 border border-gold/40 text-gold-bright"
          >
            3 variations
          </button>
        )}
      </div>

      <div className="flex gap-2 p-3">
        <Input
          ref={inputRef}
          className="min-h-11"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run(input, "one")}
          placeholder="Describe your design…"
          maxLength={1000}
          aria-label="Describe your design"
        />
        {isAuthenticated ? (
          <Button className="min-h-11" onClick={() => run(input, "one")} disabled={busy || !input.trim()}>
            Generate
          </Button>
        ) : (
          <Button className="min-h-11" onClick={() => (window.location.href = getLoginUrl())}>Sign in</Button>
        )}
      </div>
    </div>
  );
}
