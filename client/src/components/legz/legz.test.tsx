import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MoneyText } from "./MoneyText";
import { decimalToCents, formatCents } from "./money";
import { ModePill } from "./ModePill";
import { ModeSegmented } from "./ModeSegmented";
import { DEFAULT_AI_MODE, MODE_META, MODES, normalizeMode } from "./modes";
import { CheckoutStepper } from "./CheckoutStepper";
import { Placeholder } from "./Placeholder";
import { BrandName, GoldLegzText } from "./BrandName";

const text = (html: string) => html.replace(/<[^>]+>/g, "");

describe("money (integer cents)", () => {
  it("formats cents with grouping and two decimals", () => {
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(1999)).toBe("$19.99");
    expect(formatCents(123456789)).toBe("$1,234,567.89");
    expect(formatCents(-500)).toBe("\u2212$5.00");
  });
  it("rejects floats instead of rounding them", () => {
    expect(() => formatCents(19.99)).toThrow(TypeError);
    expect(() => formatCents(Number.NaN)).toThrow(TypeError);
  });
  it("parses decimal money strings without float arithmetic", () => {
    expect(decimalToCents("19.99")).toBe(1999);
    expect(decimalToCents("0.1")).toBe(10);
    expect(decimalToCents("1000")).toBe(100000);
    expect(decimalToCents("-2.50")).toBe(-250);
    expect(decimalToCents(0.1 + 0.2)).toBe(30);
    expect(decimalToCents("12.345")).toBeNull();
    expect(decimalToCents("abc")).toBeNull();
    expect(decimalToCents(null)).toBeNull();
  });
});

describe("MoneyText", () => {
  it("renders the final formatted value immediately", () => {
    const html = renderToStaticMarkup(<MoneyText cents={6400} />);
    expect(text(html)).toBe("$64.00");
    expect(html).toContain('data-money="6400"');
  });
  it("shows a deduction with a minus sign", () => {
    expect(text(renderToStaticMarkup(<MoneyText cents={1500} negative />))).toBe("\u2212$15.00");
  });
  it("never renders a float or missing amount as a number", () => {
    for (const bad of [12.5, null, undefined, Number.NaN]) {
      const html = renderToStaticMarkup(<MoneyText cents={bad as number} />);
      expect(html).toContain('data-money="unavailable"');
      expect(text(html)).not.toMatch(/\$/);
    }
  });
});

describe("mode system (never colour alone)", () => {
  it("gives every mode a distinct shape, icon and word", () => {
    const shapes = new Set(MODES.map((m) => MODE_META[m].shape));
    const icons = new Set(MODES.map((m) => MODE_META[m].icon));
    const words = new Set(MODES.map((m) => MODE_META[m].label));
    expect(shapes.size).toBe(3);
    expect(icons.size).toBe(3);
    expect(words).toEqual(new Set(["OFF", "DRAFT", "AUTO"]));
  });
  it("ModePill renders word + icon + shape for each mode", () => {
    for (const m of MODES) {
      const html = renderToStaticMarkup(<ModePill mode={m} />);
      expect(text(html)).toBe(MODE_META[m].label);
      expect(html).toContain("<svg");
      expect(html).toContain('data-shape="' + MODE_META[m].shape + '"');
    }
  });
  it("defaults AI-facing modes to DRAFT, never AUTO", () => {
    expect(DEFAULT_AI_MODE).toBe("draft");
    expect(normalizeMode(undefined)).toBe("draft");
    expect(normalizeMode("bogus")).toBe("draft");
    expect(text(renderToStaticMarkup(<ModePill mode={null} />))).toBe("DRAFT");
  });
  it("ModeSegmented marks the selection with aria-pressed and words, not colour", () => {
    const html = renderToStaticMarkup(<ModeSegmented label="Email replies" value={undefined} />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Email replies"');
    const pressed = Array.from(html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>(.*?)<\/button>/g)).map((m) => text(m[1]));
    expect(pressed).toEqual(["DRAFT"]);
    expect((html.match(/<svg/g) ?? []).length).toBe(3);
    expect(html).not.toContain('role="radio"');
  });
});

describe("CheckoutStepper", () => {
  const html = renderToStaticMarkup(
    <CheckoutStepper steps={[{ label: "Cart", state: "done" }, { label: "Shipping", state: "on" }, { label: "Pay on Square", state: "pending" }]} />
  );
  it("renders an ordered list with one current step", () => {
    expect(html.startsWith("<ol")).toBe(true);
    expect((html.match(/aria-current="step"/g) ?? []).length).toBe(1);
  });
  it("distinguishes states by icon/number and screen-reader text", () => {
    expect(html).toContain('data-state="done"');
    expect(html).toMatch(/data-state="done"[\s\S]*?<svg/);
    expect(text(html)).toContain("Cart (completed)");
    expect(text(html)).toContain("2Shipping (current step)");
    expect(text(html)).toContain("3Pay on Square (not started)");
  });
});

describe("Placeholder", () => {
  it("is a grep-able chip that announces itself", () => {
    const html = renderToStaticMarkup(<Placeholder>DATE</Placeholder>);
    expect(html).toContain('data-placeholder="owner"');
    expect(text(html)).toContain("awaiting the owner");
  });
});

describe("gold Legz wordmark", () => {
  it("wraps every Legz/LEGZ in the gold class, text unchanged", () => {
    const html = renderToStaticMarkup(<GoldLegzText text="About Legz & Co. — LEGZ" />);
    expect(text(html)).toBe("About Legz &amp; Co. — LEGZ");
    expect(html.match(/legz-gold-word/g)).toHaveLength(2);
  });
  it("BrandName renders gold Legz", () => {
    const html = renderToStaticMarkup(<BrandName />);
    expect(text(html)).toBe("Legz &amp; Co.");
    expect(html).toContain('class="legz-gold-word"');
    expect(html).toContain('src="/legz-wordmark.webp"');
  });
});
