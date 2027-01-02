import { Link } from "wouter";
import {
  Briefcase,
  Church,
  Crown,
  GraduationCap,
  Heart,
  PartyPopper,
  PenLine,
  Ruler,
  Sparkles,
  Users,
} from "lucide-react";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { LegzWordmark } from "@/components/legz/BrandName";
import { useBrandLogo } from "@/components/legz/AppearanceProvider";

/**
 * /custom-shirts — premium marketing landing for made-to-order custom
 * shirts, matching the Home/About black-and-gold treatment (premium
 * hero, sparkle field, gold rule, exact LEGZ artwork). Copy is drawn
 * only from ABOUT-FOUNDER.md (Dec 23, 2026): owner-led, handmade care,
 * details confirmed before production. No prices, no production-method
 * claims (unconfirmed), no turnaround or fulfillment promises.
 */

// Exact logo LEGZ crop for the Legz word in headings.
const Legz = LegzWordmark;

// Craft process, verbatim in substance from ABOUT-FOUNDER.md § Craft Process,
// minus the bracketed confirm-before-publishing notes.
const STEPS = [
  {
    title: "Share the idea",
    body: "Send a design, photo, logo, wording, or rough concept — it doesn't have to be finished to get started.",
  },
  {
    title: "Confirm the details",
    body: "Garment, size, color, design placement, personalization, quantity, price, and timeline are confirmed before production.",
  },
  {
    title: "Prepare the design",
    body: "Artwork is sized and positioned for the selected garment, so the design sits where it should.",
  },
  {
    title: "Make it by hand",
    body: "Each piece is produced and inspected with attention to alignment, finish, and personalization accuracy.",
  },
  {
    title: "Final check and handoff",
    body: "The finished order is checked against the confirmed details before it reaches you.",
  },
] as const;

// What a custom shirt can carry — ABOUT-FOUNDER.md hero copy, as cards
// instead of a wall of text.
const OCCASIONS = [
  { icon: Users, title: "Family names", body: "Reunions, matching sets, and the name spelled exactly right." },
  { icon: Church, title: "Church groups", body: "Ministries, choirs, and events that bring people together." },
  { icon: GraduationCap, title: "School memories", body: "Classes, teams, and milestones worth keeping." },
  { icon: Briefcase, title: "Business logos", body: "Your brand, worn with pride by the people behind it." },
  { icon: PartyPopper, title: "Celebrations", body: "Birthdays, showers, and days that deserve their own shirt." },
  { icon: Heart, title: "Memorials", body: "A name and a memory, carried close and handled with care." },
] as const;

const PERSONALIZATION = [
  {
    icon: PenLine,
    title: "Names spelled right",
    body: "From a name added to a favorite design to a custom idea brought to life on apparel, spelling is checked carefully — because personalization is the point.",
  },
  {
    icon: Ruler,
    title: "Size, color & placement help",
    body: "You get help choosing the right garment, size, color, placement, and personalization, and questions are answered by a real person.",
  },
  {
    icon: Crown,
    title: "Made to order, not mass-produced",
    body: "This is not anonymous merchandise. It's a small, owner-led shop where customers are treated like people — not order numbers.",
  },
] as const;

export default function CustomShirts() {
  const logoSrc = useBrandLogo();
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main>
        {/* Hero — same premium black/gold treatment as Home */}
        <section className="premium-hero sparkle-field border-b border-gold/20">
          <div className="mx-auto max-w-[1280px] px-4 py-16 text-center sm:px-10 sm:py-24">
            <img
              src={logoSrc}
              alt="Legz & Co. — Custom Apparel & Design"
              className="mx-auto mb-8 h-32 w-auto max-w-full drop-shadow-[0_10px_40px_rgba(212,175,55,0.35)] sm:h-44"
            />
            <p className="legz-eyebrow">Custom Apparel &amp; Design</p>
            <h1 className="legz-h1 legz-gradient-text mx-auto mt-4 max-w-3xl">
              Custom shirts, made personal by <Legz /> &amp; Co.
            </h1>
            <p className="legz-muted mx-auto mt-5 max-w-2xl text-base leading-relaxed sm:text-lg">
              A custom shirt is never just a shirt. It carries a name, a
              memory, a team, a celebration — the pieces that mean something
              to the person ordering them.
            </p>
            <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link href="/products" className="legz-btn legz-btn--primary legz-btn--lg">
                Shop custom apparel
              </Link>
              <Link href="/design-studio" className="legz-btn legz-btn--secondary legz-btn--lg">
                <Sparkles className="h-4 w-4" aria-hidden="true" /> Start a custom design
              </Link>
            </div>
            <div className="gold-rule mx-auto mt-14 max-w-md" aria-hidden="true" />
            <p className="mt-6 text-xs uppercase tracking-[0.25em] text-muted-foreground">
              01 The idea · 02 The details · 03 Made by hand · 04 Checked before handoff
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-[1280px] px-4 pb-16 sm:px-10">
          {/* What it can carry — occasion gallery cards */}
          <section aria-labelledby="custom-shirts-occasions" className="py-14">
            <p className="legz-eyebrow text-center">Made To Mean Something</p>
            <h2 id="custom-shirts-occasions" className="legz-h2 mt-3 text-center">
              One shirt. <span className="text-gold-gradient">A whole story.</span>
            </h2>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {OCCASIONS.map(({ icon: Icon, title, body }) => (
                <article key={title} className="legz-card legz-card--raised">
                  <Icon className="h-8 w-8 text-primary" aria-hidden="true" />
                  <h3 className="legz-display mt-4 text-xl">{title}</h3>
                  <p className="legz-muted mt-2 text-sm leading-relaxed">{body}</p>
                </article>
              ))}
            </div>
          </section>

          {/* Owner split — portrait + personalization, like About */}
          <section aria-labelledby="custom-shirts-personal" className="py-8">
            <div className="grid items-start gap-10 md:grid-cols-[42%_58%]">
              <figure className="m-0">
                <img
                  src="/heather-founder-portrait.webp"
                  alt="Heather Lee, founder and owner of Legz & Co. Custom Apparel & Design"
                  width={1000}
                  height={1250}
                  loading="lazy"
                  className="h-auto w-full rounded-xl border-2 border-[#d4af37] shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
                />
                <figcaption className="legz-muted mt-3 text-center text-sm">
                  Heather Lee, founder and owner — every order checked by hand
                </figcaption>
              </figure>
              <div>
                <p className="legz-eyebrow">Handmade · Professional · Personal</p>
                <h2 id="custom-shirts-personal" className="legz-h2 mt-3">
                  Personalization, checked detail by detail
                </h2>
                <p className="legz-muted mt-4 leading-relaxed">
                  A misspelled name or the wrong size is not a small mistake
                  when the piece was made for a special moment. Premium here
                  does not mean impersonal — it means polished, personal, and
                  done right.
                </p>
                <div className="mt-8 grid gap-4">
                  {PERSONALIZATION.map(({ icon: Icon, title, body }) => (
                    <article key={title} className="legz-card flex gap-4">
                      <Icon className="mt-1 h-7 w-7 shrink-0 text-primary" aria-hidden="true" />
                      <div>
                        <h3 className="legz-display text-lg">{title}</h3>
                        <p className="legz-muted mt-1 text-sm leading-relaxed">{body}</p>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="mt-8">
                  <Link href="/about" className="legz-btn legz-btn--secondary legz-btn--lg">
                    Meet the Owner
                  </Link>
                </div>
              </div>
            </div>
          </section>

          {/* How it works — the five-step craft process */}
          <section aria-labelledby="custom-shirts-how" className="py-14">
            <p className="legz-eyebrow text-center">Our Craft Process</p>
            <h2 id="custom-shirts-how" className="legz-h2 mt-3 text-center">
              How a <Legz /> custom shirt gets made
            </h2>
            <p className="legz-muted mx-auto mt-3 max-w-2xl text-center leading-relaxed">
              Clear communication, accurate details, and pride in the finished
              work — details are checked before production, not after.
            </p>
            <ol className="mt-10 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {STEPS.map((step, i) => (
                <li key={step.title} className="legz-card legz-card--raised">
                  <span
                    aria-hidden="true"
                    className="legz-num inline-flex h-10 w-10 items-center justify-center rounded-full border font-bold"
                    style={{ borderColor: "#d4af37", color: "#d4af37" }}
                  >
                    {i + 1}
                  </span>
                  <h3 className="legz-display mt-4 text-lg">{step.title}</h3>
                  <p className="legz-muted mt-2 text-sm leading-relaxed">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* Closing CTA — premium hero band, like Home */}
        <section className="premium-hero sparkle-field border-y border-gold/20">
          <div className="mx-auto max-w-[1280px] px-4 py-16 text-center sm:px-10 sm:py-20">
            <h2 className="legz-h2">
              Ready to make it yours with <Legz />?
            </h2>
            <p className="legz-muted mx-auto mt-4 max-w-xl leading-relaxed">
              Browse the shop for a design you love, or head to the Design
              Studio to plan your own words, style, and placement.
            </p>
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link href="/products" className="legz-btn legz-btn--primary legz-btn--lg">
                Shop custom apparel
              </Link>
              <Link href="/design-studio" className="legz-btn legz-btn--secondary legz-btn--lg">
                Open the Design Studio
              </Link>
            </div>
            <div className="gold-rule mx-auto mt-12 max-w-md" aria-hidden="true" />
          </div>
        </section>
      </main>
      <StoreFooter />
    </div>
  );
}
