import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { ContactCta, HelpShell, LegzGold, SHOP, ShopInfoCard } from "./helpShared";

/**
 * /policies — current shop info stated plainly. Owner-posted policy text from
 * store settings wins when present; anything not posted is "message us to
 * confirm", never an invented guarantee or refund rule.
 */
export default function Policies() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const s = status.data;
  const p = s?.policies;

  const sections: Array<[string, React.ReactNode]> = [
    ["Pickup", <>{SHOP.pickup} We will confirm your pickup appointment with you when your order is ready.</>],
    ["Local delivery",
      <>Local delivery is {SHOP.deliveryFee} to {SHOP.deliveryAreas.join(", ")}. Message us to confirm delivery to your address and timing before you order.</>],
    ["Shipping beyond the local area",
      <>Shipping outside the local delivery towns is not posted as a standard option right now. Message us to confirm whether we can ship your order and what it would cost.</>],
    ["Turnaround & rush",
      s?.turnaround
        ? <>Turnaround set by the store: {s.turnaround}. {SHOP.rush}</>
        : <>{SHOP.turnaround} {SHOP.rush}</>],
    ["Personalization & spelling",
      <>{SHOP.spelling} Please double-check names, sizes, and colors when you confirm your order — custom pieces are made especially for you. If you spot a mistake after ordering, message us right away with your order number.</>],
    ["Deposit & proof approval",
      <>{SHOP.spelling} A written deposit rule is not posted yet — message us to confirm what is due and when for your piece before production starts.</>],
    ["Refunds, remakes & problems",
      p?.refund
        ? <span className="whitespace-pre-wrap">{p.refund}</span>
        : <>There is no posted written refund policy yet, so problems are handled with you directly. Message us with your order number and a photo of the problem, and we will confirm the next step for your order.</>],
  ];
  if (p?.privacy) sections.push(["Privacy", <span className="whitespace-pre-wrap">{p.privacy}</span>]);
  if (p?.terms) sections.push(["Terms", <span className="whitespace-pre-wrap">{p.terms}</span>]);

  return (
    <HelpShell
      eyebrow="Policies"
      title={<><LegzGold /> shop policies</>}
      intro="How pickup, delivery, timing, and custom details work right now — stated plainly, with anything unconfirmed marked as a message away."
    >
      <div className="mt-6">
        <ShopInfoCard turnaround={s?.turnaround} />
      </div>

      <div className="mt-6 flex flex-col gap-4">
        {sections.map(([title, body]) => (
          <section key={title} className="legz-card" aria-label={title}>
            <h2 className="legz-h3">{title}</h2>
            <p className="legz-muted mt-2 text-sm leading-relaxed">{body}</p>
          </section>
        ))}
      </div>

      {!p?.privacy && !p?.terms && (
        <p className="legz-faint mt-6 text-sm">
          Written privacy and terms pages are not posted yet. Questions about how your order
          information is handled? <Link href="/contact" className="legz-link">Message us to confirm</Link>.
        </p>
      )}

      <ContactCta />
    </HelpShell>
  );
}
