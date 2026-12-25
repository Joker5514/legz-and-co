import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { FaqList, LegzGold, SHOP, ShopInfoCard, buildFaqs } from "./helpShared";

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<Router ssrPath="/faq">{node}</Router>);

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("verified shop facts (help/faq/contact/policies)", () => {
  it("states the current public shop info exactly", () => {
    expect(SHOP.town).toBe("Theodore, Alabama");
    expect(SHOP.pickup).toContain("Free local pickup by appointment");
    expect(SHOP.deliveryFee).toBe("$15");
    expect(SHOP.deliveryAreas).toEqual([
      "Mobile", "West Mobile", "Theodore", "Irvington", "Grand Bay", "Saraland",
    ]);
    expect(SHOP.turnaround).toContain("2–3 business days after payment");
    expect(SHOP.rush).toContain("$20 rush");
    expect(SHOP.spelling).toContain("confirmed with you before printing");
  });

  it("renders Legz in logo brush-gold wordmark", () => {
    expect(renderToStaticMarkup(<LegzGold />)).toContain("legz-gold-word");
  });

  it("shop info card shows pickup, delivery areas, turnaround, rush", () => {
    const t = text(render(<ShopInfoCard />));
    for (const s of ["Free local pickup by appointment", "$15", "Grand Bay", "Saraland",
      "2–3 business days after payment", "$20 rush", "message us to confirm"]) {
      expect(t.toLowerCase()).toContain(s.toLowerCase());
    }
  });

  it("owner-set turnaround wins over the default copy", () => {
    const t = text(render(<ShopInfoCard turnaround="5 business days" />));
    expect(t).toContain("5 business days");
    expect(t).not.toContain("2–3 business days");
  });
});

describe("FAQ copy honesty", () => {
  const faqs = buildFaqs();
  const all = text(render(<FaqList items={faqs} />));

  it("covers the core questions", () => {
    const qs = faqs.map(([q]) => q);
    expect(qs.length).toBeGreaterThanOrEqual(10);
    expect(qs.join(" ")).toMatch(/rush/i);
    expect(qs.join(" ")).toMatch(/track|check my order/i);
  });

  it("phrases unconfirmed items as message-us-to-confirm, never bracket notes", () => {
    expect(all.toLowerCase()).toContain("message us to confirm");
    expect(all).not.toMatch(/\[[^\]]*(confirm|todo|tbd)[^\]]*\]/i);
  });

  it("invents no guarantees, refund promises, or personal contact details", () => {
    expect(all).not.toMatch(/guarantee|money[- ]back|full refund|free returns/i);
    expect(all).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // no email
    expect(all).not.toMatch(/\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/); // no phone
  });

  it("accordion summaries are 44px tap targets", () => {
    const html = render(<FaqList items={faqs.slice(0, 1)} />);
    expect(html).toContain("min-h-11");
    expect(html).toContain("<details");
  });
});

describe("Grok Mosaic reconcile (Dec 25)", () => {
  it("FAQ questions carry stable deep-link ids for hash opening", async () => {
    const { faqId } = await import("./helpShared");
    expect(faqId("How long does my order take?")).toBe("faq-how-long-does-my-order-take");
    const html = render(<FaqList items={buildFaqs()} />);
    expect(html).toContain('id="faq-how-long-does-my-order-take"');
    expect(html).toContain("scroll-mt-24");
  });

  it("FAQ answer links are 44px tap targets", () => {
    const html = render(<FaqList items={buildFaqs()} />);
    // Track / My orders / contact-form answer links
    expect(html.match(/legz-link inline-flex min-h-11 items-center/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
