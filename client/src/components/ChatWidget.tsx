import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND } from "@shared/brand";
import { BrandName, GoldLegzText } from "@/components/legz/BrandName";

type Msg = { from: "you" | "ai"; text: string };

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([
    { from: "ai", text: `Hey! Welcome to ${BRAND.name}. Ask about custom designs, pricing, sizing, shipping, or your order.` },
  ]);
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
  const send = () => {
    const text = input.trim();
    if (!text || chat.isPending) return;
    setMsgs((m) => [...m, { from: "you", text }]);
    setInput("");
    chat.mutate({ sessionId, message: text });
  };
  if (!open)
    return (
      <Button data-legz-float className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-50 min-h-11 rounded-full shadow-lg" onClick={() => setOpen(true)}>
        💬 Chat with us
      </Button>
    );
  return (
    <div data-legz-float className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-50 w-[92vw] max-w-sm rounded-2xl border bg-background shadow-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div className="flex items-center gap-2">
          <img src={BRAND.logoDark} alt="" className="h-8 w-auto" />
          <div>
            <div className="font-semibold text-sm"><BrandName variant="and" /> assistant</div>
            <div className="text-xs text-muted-foreground">AI answers instantly · owner for the rest</div>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>✕</Button>
      </div>
      <div className="h-80 overflow-y-auto p-3 space-y-2">
        {msgs.map((m, i) => (
          <div key={i} className={m.from === "you" ? "text-right" : "text-left"}>
            <span className={`inline-block rounded-2xl px-3 py-2 text-sm ${m.from === "you" ? "bg-primary text-primary-foreground" : "bg-muted"}`}><GoldLegzText text={m.text} /></span>
          </div>
        ))}
        {chat.isPending && <div className="text-sm text-muted-foreground">Typing…</div>}
      </div>
      <div className="flex gap-2 p-3 border-t">
        <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about a custom tee…"
          onKeyDown={(e) => e.key === "Enter" && send()} />
        <Button onClick={send} disabled={chat.isPending}>Send</Button>
      </div>
    </div>
  );
}
