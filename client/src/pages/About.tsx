import { Link } from "wouter";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { GoldLegzText } from "@/components/legz/BrandName";

/** Public About / Meet the Founder page. Bio copy is the owner-approved
 * Option 4+1 mix (Dec 25, 2026); portrait is rendered artwork from
 * owner-supplied references, labeled internally as such. */
export default function About() {
  return (
    <>
      <StoreHeader />
      <main className="legz-page" style={{ maxWidth: 980, margin: "0 auto", padding: "24px 16px 48px" }}>
        <p className="legz-muted" style={{ letterSpacing: 3, fontSize: 12, textAlign: "center" }}>
          <GoldLegzText text="LEGZ & CO. — CUSTOM APPAREL & DESIGN" />
        </p>
        <h1 className="legz-display text-3xl" style={{ textAlign: "center" }}><GoldLegzText text="About Legz & Co." /></h1>
        <p className="legz-muted" style={{ textAlign: "center" }}>Personal service. Careful details. Handmade pride.</p>

        <div style={{ display: "grid", gap: 24, marginTop: 12 }} className="md:grid-cols-[42%_58%]">
          <figure style={{ margin: 0 }}>
            <img
              src="/heather-founder-portrait.webp"
              alt="Heather Lee, founder and owner of Legz & Co. Custom Apparel & Design"
              width={1000}
              height={1250}
              style={{ width: "100%", height: "auto", borderRadius: 12, border: "2px solid var(--gold, #d4af37)" }}
            />
            <figcaption className="legz-muted" style={{ fontSize: 14, marginTop: 8, textAlign: "center" }}>
              Heather Lee, founder and owner
            </figcaption>
          </figure>

          <section>
            <h2 className="legz-display text-2xl">Meet the Founder — Heather Lee</h2>
            <p style={{ marginTop: 14, lineHeight: 1.7 }}>
              <GoldLegzText text="Legz & Co." /> Custom Apparel &amp; Design is a local, owner-led custom apparel shop in Theodore,
              Alabama, built on personal service, precise details, and pride in finished work. We create
              made-to-order pieces with handmade care — from personalized crewnecks to custom designs confirmed
              detail by detail before production.
            </p>
            <p style={{ marginTop: 14, lineHeight: 1.7 }}>
              Behind the shop is founder and owner Heather Lee, whose career spans more than ten years of
              high-volume customer service and administrative operations, including dispatch and customer care
              with Mobile Answering Service and detailed documentation, records, inventory, and bookkeeping
              support with Dean McCrary Imports. Heather also works as a millwright and welder, a hands-on trade
              that demands accuracy, inspection, accountability, and respect for workmanship.
            </p>
            <p style={{ marginTop: 14, lineHeight: 1.7 }}>
              That mix shapes everything we do: listen first, confirm spelling, size, color, and placement, keep
              orders organized, inspect finished work, and communicate honestly about timing. Every name spelled
              right, every detail checked, and every customer treated like a person — not an order number.
              Premium here does not mean impersonal. It means polished, personal, and done right.
            </p>

            <div className="legz-card" style={{ padding: 18, marginTop: 20 }}>
              <h3 className="legz-display text-lg">Founder quick facts</h3>
              <ul style={{ marginTop: 10, paddingLeft: 18, lineHeight: 1.7 }}>
                <li>10+ years customer service, dispatch, and administrative operations</li>
                <li>Millwright — Millwright Local Union 1076; welding program, Louisville Technical Institute</li>
                <li>Aerial-lift, OSHA 10 &amp; 12, and welding certifications</li>
                <li>Owner-led: details confirmed before production, finished work inspected</li>
              </ul>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 20 }}>
              <Link href="/products" className="legz-btn legz-btn--primary min-h-11">Shop Custom Apparel</Link>
              <Link href="/design-studio" className="legz-btn legz-btn--ghost min-h-11">Design Studio</Link>
            </div>
          </section>
        </div>
      </main>
      <StoreFooter />
    </>
  );
}
