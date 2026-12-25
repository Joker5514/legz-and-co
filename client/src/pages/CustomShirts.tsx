import { Link } from "wouter";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";

/**
 * /custom-shirts — marketing landing for made-to-order custom shirts.
 * Copy is drawn only from ABOUT-FOUNDER.md (Dec 23, 2026): owner-led,
 * handmade care, details confirmed before production. No prices, no
 * production-method claims (vinyl/DTF/embroidery/etc. are unconfirmed),
 * no turnaround or fulfillment promises.
 */

// Local gold span for the Legz word in headings (BrandName is another lane).
const Legz = () => <span style={{ color: "#d4af37" }}>Legz</span>;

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

const PERSONALIZATION = [
  {
    title: "Names spelled right",
    body: "From a name added to a favorite design to a custom idea brought to life on apparel, spelling is checked carefully — because personalization is the point.",
  },
  {
    title: "Size, color & placement help",
    body: "You get help choosing the right garment, size, color, placement, and personalization, and questions are answered by a real person.",
  },
  {
    title: "Made to order, not mass-produced",
    body: "This is not anonymous merchandise. It's a small, owner-led shop where customers are treated like people — not order numbers.",
  },
] as const;

export default function CustomShirts() {
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-[1280px] px-4 pb-16 sm:px-10">
        {/* Hero */}
        <section className="py-12 text-center sm:py-16">
          <img
            src="/legz-co-logo-dark.png"
            alt="Legz & Co. — Custom Apparel & Design"
            className="mx-auto mb-6 h-24 w-auto max-w-full sm:h-32"
          />
          <p className="legz-eyebrow">Custom Apparel &amp; Design</p>
          <h1 className="legz-h1 legz-gradient-text mx-auto mt-3 max-w-3xl">
            Custom shirts, made personal by <Legz /> &amp; Co.
          </h1>
          <p className="legz-muted mx-auto mt-4 max-w-2xl text-base leading-relaxed sm:text-lg">
            A custom shirt is never just a shirt. It can carry a family name, a
            church group, a school memory, a business logo, a celebration, a
            memorial, or an inside joke only the right people understand.{" "}
            <Legz /> &amp; Co. exists for those pieces — the ones that mean
            something to the person ordering them.
          </p>
          <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Link href="/products" className="legz-btn legz-btn--primary legz-btn--lg">
              Shop custom apparel
            </Link>
            <Link href="/design-studio" className="legz-btn legz-btn--secondary legz-btn--lg">
              Start a custom design
            </Link>
          </div>
        </section>

        {/* How it works — the five-step craft process */}
        <section aria-labelledby="custom-shirts-how" className="py-8">
          <p className="legz-eyebrow text-center">Our Craft Process</p>
          <h2 id="custom-shirts-how" className="legz-h2 mt-3 text-center">
            How a <Legz /> custom shirt gets made
          </h2>
          <p className="legz-muted mx-auto mt-3 max-w-2xl text-center leading-relaxed">
            Clear communication, accurate details, and pride in the finished
            work — every order is handled with the same standard, and details
            are checked before production, not after.
          </p>
          <ol className="mt-8 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {STEPS.map((step, i) => (
              <li key={step.title} className="legz-card">
                <span
                  aria-hidden="true"
                  className="legz-num inline-flex h-9 w-9 items-center justify-center rounded-full border font-bold"
                  style={{ borderColor: "#d4af37", color: "#d4af37" }}
                >
                  {i + 1}
                </span>
                <h3 className="legz-display mt-3 text-lg">{step.title}</h3>
                <p className="legz-muted mt-2 text-sm leading-relaxed">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Personalization */}
        <section aria-labelledby="custom-shirts-personal" className="py-8">
          <p
            className="legz-eyebrow whitespace-nowrap text-center"
            style={{ fontSize: 10.5, letterSpacing: ".2em" }}
          >
            Handmade, Professional, Personal
          </p>
          <h2 id="custom-shirts-personal" className="legz-h2 mt-3 text-center">
            Personalization, checked detail by detail
          </h2>
          <p className="legz-muted mx-auto mt-3 max-w-2xl text-center leading-relaxed">
            A misspelled name or the wrong size is not a small mistake when the
            piece was made for a special moment. Premium here does not mean
            impersonal — it means polished, personal, and done right.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {PERSONALIZATION.map((card) => (
              <article key={card.title} className="legz-card">
                <h3 className="legz-display text-lg">{card.title}</h3>
                <p className="legz-muted mt-2 text-sm leading-relaxed">{card.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="legz-card legz-card--raised mt-8 px-4 py-10 text-center sm:px-10">
          <h2 className="legz-h2">
            Ready to make it yours with <Legz />?
          </h2>
          <p className="legz-muted mx-auto mt-3 max-w-xl leading-relaxed">
            Browse the shop for a design you love, or head to the Design Studio
            to plan your own words, style, and placement.
          </p>
          <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Link href="/products" className="legz-btn legz-btn--primary legz-btn--lg">
              Shop custom apparel
            </Link>
            <Link href="/design-studio" className="legz-btn legz-btn--secondary legz-btn--lg">
              Open the Design Studio
            </Link>
          </div>
        </section>
      </main>
      <StoreFooter />
    </div>
  );
}
