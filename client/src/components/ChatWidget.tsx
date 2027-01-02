import { useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND } from "@shared/brand";
import { BrandName, GoldLegzText } from "@/components/legz/BrandName";
import { useBrandLogo } from "@/components/legz/AppearanceProvider";

type Msg = { from: "you" | "ai"; text: string };

export default function ChatWidget() {
  const logoSrc = useBrandLogo();
  const [open, setOpen] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([
    { from: "ai", text: `Hey! Welcome to ${BRAND.name}. Ask about custom designs, pricing, sizing, shipping, or your order.` },
  ]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sessionId = useMemo(() => {
    const existing = sessionStorage.getItem("legz-chat-session");
    if (existing) return existing;
    const id = `web-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    sessionStorage.setItem("legz-chat-session", id);
    return id;
  }, []);
  const chat = trpc.ops.chat.useMutation({
    onSuccess: (r) => setMsgs((m) => [...m, { from: "ai", text: r.reply }]),
    onError: () => setMsgs((m) => [...m, { from: "ai", text: "Something hiccuped — try again in a moment, or message us on social media." }]),
  });
  const close = () => { setOpen(false); window.dispatchEvent(new CustomEvent("legz-float-close", { detail: "chat" })); setTimeout(() => triggerRef.current?.focus(), 50); };
  useEffect(() => {
    if (open) {
      window.dispatchEvent(new CustomEvent("legz-float-open", { detail: "chat" }));
      inputRef.current?.focus();
    }
  }, [open ]);
  useEffect(() => {
    const onOther = (e: Event) => { if ((e as CustomEvent).detail !== "chat") { setOpen(false); setSuppressed(true); } };
    const onClose = (e: Event) => { if ((e as CustomEvent).detail !== "chat") setSuppressed(false); };
    window.addEventListener("legz-float-open", onOther);
    window.addEventListener("legz-float-close", onClose);
    return () => { window.removeEventListener("legz-float-open", onOther); window.removeEventListener("legz-float-close", onClose); };
  }, []);
  const send = () => {
    const text = input.trim();
    if (!text || chat.isPending) return;
    setMsgs((m) => [...m, { from: "you", text }]);
    setInput("");
    chat.mutate({ sessionId, message: text });
  };
  if (suppressed && !open) return null;
  if (!open)
    return (
      <Button ref={triggerRef} data-legz-float aria-haspopup="dialog" aria-expanded={false}
        className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-50 min-h-11 rounded-full shadow-lg" onClick={() => setOpen(true)}>
        Chat with us
      </Button>
    );
  return (
    <div data-legz-float role="dialog" aria-modal="false" aria-label="Chat with Legz and Co"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-50 flex max-h-[calc(100dvh-5.5rem)] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div className="flex items-center gap-2">
          <img src={logoSrc} alt="" className="h-8 w-auto" />
          <div>
            <div className="font-semibold text-sm"><BrandName variant="and" /> assistant</div>
            <div className="text-xs text-muted-foreground">Ask anything · owner reviews replies</div>
          </div>
        </div>
        <Button variant="ghost" size="sm" className="min-h-11 min-w-11" aria-label="Close chat" onClick={close}>✕</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2" aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={m.from === "you" ? "text-right" : "text-left"}>
            <span className={`inline-block rounded-2xl px-3 py-2 text-sm ${m.from === "you" ? "bg-primary text-primary-foreground" : "bg-muted"}`}><GoldLegzText text={m.text} /></span>
          </div>
        ))}
        {chat.isPending && <div className="text-sm text-muted-foreground" role="status">Typing…</div>}
      </div>
      <div className="flex gap-2 p-3 border-t">
        <Input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about a custom tee…"
          aria-label="Ask the Legz and Co assistant" className="min-h-11"
          onKeyDown={(e) => e.key === "Enter" && send()} />
        <Button className="min-h-11" onClick={send} disabled={chat.isPending}>Send</Button>
      </div>
    </div>
  );
}
