import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Search } from "lucide-react";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { EmptyState } from "@/components/legz/EmptyState";

/** Helpful 404: nav, shop search, orders and contact — never a dead end. */
export default function NotFound() {
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-10 sm:px-10">
        <div className="legz-card">
          <EmptyState headingLevel={1} title="That page isn't here"
            body="It may have moved when the store switched over. Search the shop, check your order, or talk to us — we'll point you right."
            action={
              <div className="flex flex-col items-center gap-4 w-full">
                <form className="flex flex-wrap justify-center gap-2 w-full max-w-md" role="search"
                  aria-label="Search the shop"
                  onSubmit={(e) => { e.preventDefault(); navigate("/products" + (q.trim() ? "?q=" + encodeURIComponent(q.trim()) : "")); }}>
                  <div className="legz-input flex-1 min-w-[200px]">
                    <label htmlFor="nf-search" className="sr-only">Search products</label>
                    <input id="nf-search" className="legz-field w-full" type="search"
                      placeholder="Search hoodies, tees…" value={q}
                      onChange={(e) => setQ(e.target.value)} autoComplete="off" />
                  </div>
                  <button type="submit" className="legz-btn legz-btn--primary min-h-11">
                    <Search className="h-4 w-4" aria-hidden="true" /> Search shop
                  </button>
                </form>
                <nav className="flex flex-wrap justify-center gap-3" aria-label="Helpful links">
                  {[["/", "Home"], ["/shop", "Shop"], ["/help", "Help"], ["/faq", "FAQ"],
                    ["/contact", "Contact"], ["/policies", "Policies"], ["/track", "Track order"]].map(([href, label]) => (
                    <Link key={href} href={href} className="legz-btn legz-btn--secondary min-h-11">{label}</Link>
                  ))}
                </nav>
              </div>
            } />
        </div>
      </main>
      <StoreFooter />
    </div>
  );
}
