import { Link } from "wouter";
import { ArrowRight, ClipboardCheck, Eye, MessageSquareHeart, Shirt, UserRound } from "lucide-react";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { LegzWordmark } from "@/components/legz/BrandName";
import { LEGZ_GOLD } from "./Shop";

const gold = { color: LEGZ_GOLD } as const;

const STANDARDS = [
  {
    icon: Shirt,
    title: "Chosen for the piece, not pulled off a rack",
    body: "Every order starts with the right garment for the job. Size, color, design placement, and personalization are confirmed with you before production, so what gets made is what you actually asked for — not an anonymous, mass-produced guess.",
  },
  {
    icon: ClipboardCheck,
    title: "Details checked before production",
    body: "Names, dates, sizes, colors, placement, and spelling are checked carefully because personalization is the point. If something needs clarification, you hear about it before production — not after. Order information is kept organized, and questions are answered by a real person.",
  },
  {
    icon: Eye,
    title: "Inspected before handoff",
    body: "Finished work is inspected against the confirmed details — alignment, finish, and personalization accuracy — before it leaves the shop. Precision, inspection, and pride in finished work guide the process from setup to final check.",
  },
  {
    icon: MessageSquareHeart,
    title: "Honest about timing and options",
    body: "Timelines and options are stated plainly. If a detail, a size, or a date won't work the way you pictured it, we say so up front and help you choose the right option instead of quietly substituting something else.",
  },
] as const;

/** Presentational sourcing page (unit-tested). Standards only — this page
 * deliberately names no suppliers, materials, or certifications, because
 * none have been verified for public copy. */
export function SourcingContent() {
  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-10 sm:px-10">
      <header className="max-w-[720px]">
        <p className="legz-eyebrow"><LegzWordmark /> &amp; Co. standards</p>
        <h1 className="legz-h1 mt-3" style={gold}>Our Sourcing</h1>
        <p className="legz-muted mt-4 text-base leading-relaxed sm:text-lg">
          <LegzWordmark /> &amp; Co. is a small, owner-led custom apparel shop. Our
          standard is simple: personal service, precise details, and pride in
          the finished work. This page explains how we choose, check, and
          stand behind every piece — without dressing it up in claims we
          can&rsquo;t back.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/shop" className="legz-btn legz-btn--primary">
            Shop the collection <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link href="/about" className="legz-btn legz-btn--secondary">
            Meet the owner
          </Link>
        </div>
      </header>

      <section aria-labelledby="sourcing-standards" className="mt-12">
        <h2 id="sourcing-standards" className="legz-h2" style={gold}>
          The standards behind every order
        </h2>
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {STANDARDS.map((s) => (
            <li key={s.title} className="legz-card flex flex-col gap-3">
              <s.icon className="h-6 w-6" style={gold} aria-hidden="true" />
              <h3 className="legz-h3" style={gold}>{s.title}</h3>
              <p className="legz-muted leading-relaxed">{s.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sourcing-honest" className="legz-card mt-12">
        <h2 id="sourcing-honest" className="legz-h2" style={gold}>
          What we won&rsquo;t claim
        </h2>
        <div className="legz-muted mt-3 space-y-3 leading-relaxed">
          <p>
            You won&rsquo;t find invented supplier names, material claims, or
            certifications on this page. Where a product listing states a
            detail, that detail has been confirmed for that piece. Where it
            doesn&rsquo;t, ask us before ordering and we&rsquo;ll tell you
            plainly what we know — and what we don&rsquo;t.
          </p>
          <p>
            That honesty is the point of an owner-led shop: responsibility has
            a name. Problems are owned and corrected where possible, and
            every customer is treated like a person — not an order number.
          </p>
        </div>
      </section>

      <section aria-labelledby="sourcing-owner" className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="legz-card flex flex-col gap-3">
          <UserRound className="h-6 w-6" style={gold} aria-hidden="true" />
          <h2 id="sourcing-owner" className="legz-h3" style={gold}>Owner-led, start to finish</h2>
          <p className="legz-muted leading-relaxed">
            Founder and owner Heather Lee brings more than ten years of
            high-volume customer service and administrative operations —
            dispatch, records, inventory, and bookkeeping support — plus
            hands-on millwright and welding work, a trade that demands
            accuracy, inspection, and accountability. That mix shapes how
            every order is handled: listen first, confirm the details, keep
            it organized, inspect the finished work.
          </p>
          <Link href="/about" className="legz-link mt-auto inline-flex min-h-11 items-center gap-1 font-semibold">
            Meet Heather <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="legz-card flex flex-col gap-3">
          <ClipboardCheck className="h-6 w-6" style={gold} aria-hidden="true" />
          <h2 className="legz-h3" style={gold}>Questions before you order?</h2>
          <p className="legz-muted leading-relaxed">
            Questions about sizing, personalization, or a custom idea? Message
            <LegzWordmark /> &amp; Co. before ordering and we will help you choose the
            right option. Please double-check spelling, sizes, and colors
            when confirming your order — custom pieces are made especially
            for you.
          </p>
          <div className="mt-auto flex flex-wrap gap-3">
            <Link href="/support" className="legz-btn legz-btn--primary">
              Ask a question
            </Link>
            <Link href="/products" className="legz-btn legz-btn--ghost">
              Browse products
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

/** /sourcing — quality/detail/owner-led standards, honestly stated. */
export default function Sourcing() {
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <SourcingContent />
      <StoreFooter />
    </div>
  );
}
