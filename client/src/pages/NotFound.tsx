import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Search } from "lucide-react";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { TeeStage } from "@/components/legz/TeeStage";

export default function NotFound() {
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  return (
    <StoreLayout>
      <div className="mx-auto flex max-w-xl flex-col items-center gap-5 py-10 text-center">
        <TeeStage size="lg" alt="LEGZ & CO. crown garment preview" />
        <p className="legz-eyebrow">404</p>
        <h1 className="legz-h2">This page isn't in the shop</h1>
        <p className="legz-muted">The link may be old. Search the catalogue, go home, or send a message.</p>
        <form
          className="flex w-full flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            navigate("/products" + (q.trim() ? "?q=" + encodeURIComponent(q.trim()) : ""));
          }}
        >
          <label className="legz-input flex-1">
            <span className="sr-only">Search the catalogue</span>
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 legz-faint" aria-hidden="true" />
              <input className="legz-field pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tees, sweatshirts…" />
            </span>
          </label>
          <button type="submit" className="legz-btn legz-btn--primary">Search</button>
        </form>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/" className="legz-btn legz-btn--secondary">Home</Link>
          <Link href="/products" className="legz-btn legz-btn--ghost">Shop</Link>
          <Link href="/contact" className="legz-btn legz-btn--ghost">Contact</Link>
        </div>
      </div>
    </StoreLayout>
  );
}
