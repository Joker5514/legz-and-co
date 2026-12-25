import { useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { ChevronDown, Clock, MapPin, Truck, Zap } from "lucide-react";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { LegzWordmark } from "@/components/legz/BrandName";

/**
 * Shared shell + verified shop facts for the Help / FAQ / Contact / Policies
 * subpages. Facts below are the shop's current public info (Theodore, AL):
 * free local pickup by appointment, $15 local delivery to the listed towns,
 * made to order in 2–3 business days after payment, $20 rush when available,
 * exact spelling/placement confirmed before printing. Anything not confirmed
 * here is phrased "message us to confirm" — never invented, never a bracketed
 * placeholder, and no personal phone or email appears anywhere.
 */

/** The exact logo LEGZ crop, for headings on these pages. */
export const LegzGold = LegzWordmark;

export const SHOP = {
  town: "Theodore, Alabama",
  pickup: "Free local pickup by appointment in Theodore.",
  deliveryFee: "$15",
  deliveryAreas: ["Mobile", "West Mobile", "Theodore", "Irvington", "Grand Bay", "Saraland"],
  turnaround: "Made to order in 2–3 business days after payment.",
  rush: "$20 rush is available on some orders when the schedule allows — message us to confirm before you count on it.",
  spelling: "Exact spelling and placement are confirmed with you before printing.",
} as const;

const SUBNAV: Array<[string, string]> = [
  ["/help", "Help"],
  ["/faq", "FAQ"],
  ["/contact", "Contact"],
  ["/policies", "Policies"],
  ["/support", "Support"],
];

/** Black/gold page shell: store header, help sub-navigation, footer strip. */
export function HelpShell({ eyebrow, title, intro, children }: {
  eyebrow: string;
  title: ReactNode;
  intro: string;
  children: ReactNode;
}) {
  const [location] = useLocation();
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto w-full max-w-[960px] px-4 pb-16 pt-8 sm:px-10">
        <p className="legz-eyebrow">{eyebrow}</p>
        <h1 className="legz-h1 mt-3 break-words">{title}</h1>
        <p className="legz-muted mt-3 max-w-[640px] text-base leading-relaxed">{intro}</p>
        <nav aria-label="Help pages" className="mt-6 flex flex-wrap gap-2">
          {SUBNAV.map(([href, label]) => {
            const active = location === href;
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={`legz-btn legz-btn--sm min-h-11 ${active ? "legz-btn--primary" : "legz-btn--ghost"}`}>
                {label}
              </Link>
            );
          })}
        </nav>
        <hr className="legz-rule mt-6" />
        {children}
      </main>
      <footer className="border-t" style={{ borderColor: "var(--line-700)" }}>
        <div className="mx-auto flex w-full max-w-[960px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 sm:px-10">
          <span className="legz-display" style={{ color: "#d4af37" }}><LegzWordmark /> &amp; Co.</span>
          <span className="legz-faint text-sm">Custom Apparel &amp; Design · {SHOP.town}</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5">
            {[["/products", "Shop"], ["/track", "Track order"], ["/help", "Help"], ["/contact", "Contact"], ["/policies", "Policies"]].map(([href, label]) => (
              <Link key={href} href={href} className="legz-link inline-flex min-h-11 items-center text-sm">{label}</Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Current shop info snapshot — the verified facts, in one card. */
export function ShopInfoCard({ turnaround }: { turnaround?: string | null }) {
  const rows: Array<[ReactNode, string, string]> = [
    [<MapPin key="i" className="h-5 w-5 shrink-0" aria-hidden="true" style={{ color: "#d4af37" }} />,
      "Local pickup", SHOP.pickup],
    [<Truck key="i" className="h-5 w-5 shrink-0" aria-hidden="true" style={{ color: "#d4af37" }} />,
      `Local delivery — ${SHOP.deliveryFee}`,
      `To ${SHOP.deliveryAreas.join(", ")}. Message us to confirm delivery to your address.`],
    [<Clock key="i" className="h-5 w-5 shrink-0" aria-hidden="true" style={{ color: "#d4af37" }} />,
      "Turnaround", turnaround ? `Turnaround set by the store: ${turnaround}.` : SHOP.turnaround],
    [<Zap key="i" className="h-5 w-5 shrink-0" aria-hidden="true" style={{ color: "#d4af37" }} />,
      "Rush orders", SHOP.rush],
  ];
  return (
    <section className="legz-card" aria-labelledby="shop-info-h">
      <h2 id="shop-info-h" className="legz-h3">Current <LegzGold /> shop info</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {rows.map(([icon, label, detail]) => (
          <li key={label} className="flex min-w-0 gap-3">
            {icon}
            <span className="min-w-0">
              <strong className="block">{label}</strong>
              <span className="legz-muted text-sm leading-relaxed">{detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="legz-muted mt-4 text-sm">{SHOP.spelling}</p>
    </section>
  );
}

export type FaqItem = [string, ReactNode];

/** FAQ answers built only from verified shop info + honest "message us" gaps. */
export function buildFaqs(turnaround?: string | null): FaqItem[] {
  return [
    ["How long does my order take?",
      turnaround
        ? <>Turnaround set by the store: {turnaround}. If timing matters for a gift or event, message us before ordering so we can confirm.</>
        : <>Pieces are made to order in 2–3 business days after payment. If you need it by a certain date, message us before ordering so we can confirm it works.</>],
    ["Can I rush my order?",
      <>Sometimes. A $20 rush is available on some orders when the schedule allows. Message us to confirm rush is open for your piece before you count on a date — we would rather tell you straight than promise and miss.</>],
    ["How do I get my order?",
      <>Two local ways: free pickup by appointment in Theodore, or local delivery for $15 to Mobile, West Mobile, Theodore, Irvington, Grand Bay, and Saraland. Pickup and delivery choices are shown at checkout before you pay.</>],
    ["Do you ship outside the local area?",
      <>Shipping beyond the local delivery towns is not posted as a standard option right now. Message us to confirm whether we can ship your order and what it would cost before you order.</>],
    ["Can I put a name on it?",
      <>On customizable products, yes — add the name on the product page and type it exactly how it should read. {SHOP.spelling} Please double-check your spelling when you confirm, because custom pieces are made especially for you.</>],
    ["What if I spelled the name wrong?",
      <>Message us as soon as you notice, with your order number. If production has not started, we will fix it with you. If it has already been made, message us to confirm what options are available — we handle those case by case rather than posting a one-size rule.</>],
    ["How do I check my order?",
      <>Use <Link href="/track" className="legz-link inline-flex min-h-11 items-center">Track your order</Link> with your order number and the email or phone from checkout — no account needed. Signed in? <Link href="/orders" className="legz-link inline-flex min-h-11 items-center">My orders</Link> shows the same status.</>],
    ["What if something's wrong with my order?",
      <>Message us with your order number and a photo of the problem so we can see exactly what happened. There is no posted written refund policy yet, so we handle problems with you directly — message us to confirm the next step for your order.</>],
    ["I have a custom idea. Can you make it?",
      <>Send it through the <Link href="/contact" className="legz-link inline-flex min-h-11 items-center">contact form</Link> — describe the design, wording, garment, size, and colors you have in mind. We will confirm the details, price, and timing with you before anything is made.</>],
    ["What sizes and colors can I choose?",
      <>Available sizes and colors are listed on each product page. If you are between sizes or unsure which garment fits your idea, message us with the size you usually wear and we will help you pick before you order.</>],
    ["Do you take group or bulk orders?",
      <>Message us to confirm — tell us how many pieces, the design, sizes, and the date you need them by, and we will confirm whether we can take it on and what it would cost.</>],
  ];
}

/** Stable deep-link id for a FAQ question, e.g. /faq#faq-how-long-does-my-order-take */
export function faqId(question: string): string {
  return "faq-" + question.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * Accessible FAQ accordion (native details, 44px+ tap targets).
 * Deep links open their question: /faq#faq-<slug> opens on load and on
 * hashchange (Grok Mosaic reconcile, Dec 25 — core had no hash handling).
 */
export function FaqList({ items, openFirst = false }: { items: FaqItem[]; openFirst?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const openFromHash = () => {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (!id) return;
      const el = rootRef.current?.querySelector<HTMLDetailsElement>(`#${CSS.escape(id)}`);
      if (el) { el.open = true; el.scrollIntoView({ block: "start" }); }
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);
  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {items.map(([q, a], i) => (
        <details key={q} id={faqId(q)} className="legz-card !p-0 scroll-mt-24 overflow-hidden" open={openFirst && i === 0}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 break-words">{q}</span>
            <ChevronDown className="h-5 w-5 shrink-0" aria-hidden="true" style={{ color: "#d4af37" }} />
          </summary>
          <div className="legz-muted px-4 pb-4 text-sm leading-relaxed">{a}</div>
        </details>
      ))}
    </div>
  );
}

/** Gold call-to-action band pointing at the contact form. */
export function ContactCta() {
  return (
    <section className="legz-card legz-card--raised mt-6 text-center" aria-labelledby="cta-h">
      <h2 id="cta-h" className="legz-h3">Still need a hand from <LegzGold />?</h2>
      <p className="legz-muted mx-auto mt-2 max-w-[520px] text-sm leading-relaxed">
        Send a message and a real person at the shop will reply to the phone or email you leave.
        Include your order number if it is about an order.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <Link href="/contact" className="legz-btn legz-btn--primary min-h-11">Contact us</Link>
        <Link href="/track" className="legz-btn legz-btn--secondary min-h-11">Track your order</Link>
      </div>
    </section>
  );
}
