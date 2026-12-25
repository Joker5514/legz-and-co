import { Fragment } from "react";

/**
 * Brand wordmark treatment (Randy, Dec 25 2026): every visible "Legz"
 * (or "LEGZ") in site UI renders in the logo gold. Use GoldLegzText for
 * any string containing the brand name instead of scattering spans.
 * Plain-text contexts (alt text, SEO title, email subjects, chat
 * messages) stay plain strings — never wrap those.
 */
export function GoldLegzText({ text }: { text: string }) {
  const parts = text.split(/(Legz|LEGZ)/g);
  return (
    <>
      {parts.map((part, i) =>
        part === "Legz" || part === "LEGZ" ? (
          <span key={i} className="legz-gold-word">{part}</span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** Full brand name with the gold "Legz" wordmark. */
export function BrandName({ variant = "amp" }: { variant?: "amp" | "and" }) {
  return <GoldLegzText text={variant === "amp" ? "Legz & Co." : "Legz and Co"} />;
}
