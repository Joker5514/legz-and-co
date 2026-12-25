import { Fragment } from "react";

/**
 * Brand wordmark (Randy, Dec 25 2026): every visible "Legz" (or "LEGZ")
 * renders as Randy's exact LEGZ + crown artwork (Dec 25 2026 upload,
 * checkerboard removed to true transparency;
 * client/public/legz-wordmark.webp, transparent PNG fallback at
 * legz-wordmark.png) — not a look-alike font. The image is decorative;
 * the word stays in the DOM as visually-hidden text for screen readers
 * and copy/paste. Plain-text contexts (alt text, SEO title, email
 * subjects) stay plain strings — never wrap those.
 */
export function LegzWordmark({ text = "Legz" }: { text?: string }) {
  return (
    <span className="legz-gold-word" role="img" aria-label={text}>
      <img src="/legz-wordmark.webp" alt="" aria-hidden="true" draggable={false} />
      <span className="sr-only">{text}</span>
    </span>
  );
}

export function GoldLegzText({ text }: { text: string }) {
  const parts = text.split(/(Legz|LEGZ)/g);
  return (
    <>
      {parts.map((part, i) =>
        part === "Legz" || part === "LEGZ" ? (
          <LegzWordmark key={i} text={part} />
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** Full brand name with the exact logo "Legz" wordmark. */
export function BrandName({ variant = "amp" }: { variant?: "amp" | "and" }) {
  return <GoldLegzText text={variant === "amp" ? "Legz & Co." : "Legz and Co"} />;
}
