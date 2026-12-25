import { Link } from "wouter";
import { FileText, HelpCircle, MessageCircle, PackageSearch, Shirt, Store } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { ContactCta, FaqList, HelpShell, LegzGold, ShopInfoCard, buildFaqs } from "./helpShared";

/** /help — Help & Customer Service hub for Legz & Co. */
export default function Help() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const faqs = buildFaqs(status.data?.turnaround);

  const cards = [
    { href: "/track", icon: PackageSearch, title: "Track your order", body: "Check status with your order number — no account needed." },
    { href: "/faq", icon: HelpCircle, title: "Frequently asked questions", body: "Turnaround, pickup, delivery, rush, and personalization answers." },
    { href: "/contact", icon: MessageCircle, title: "Contact the shop", body: "Send a message and get a reply at your phone or email." },
    { href: "/policies", icon: FileText, title: "Shop policies", body: "Pickup, delivery, timing, and how custom details are confirmed." },
    { href: "/shop", icon: Store, title: "Shop the store", body: "Browse what is showing in the shop right now." },
    { href: "/custom-shirts", icon: Shirt, title: "Custom shirts", body: "How custom pieces work, from your words to a confirmed design." },
  ];

  return (
    <HelpShell
      eyebrow="Help & Customer Service"
      title={<>Help from <LegzGold /> &amp; Co.</>}
      intro="Real answers about ordering, pickup, delivery, and custom pieces — plus a direct line to the shop when you need a person."
    >
      <section aria-label="Ways we can help" className="mt-6 grid gap-4 sm:grid-cols-2">
        {cards.map(({ href, icon: Icon, title, body }) => (
          <Link key={href} href={href} className="legz-card block min-h-11 no-underline">
            <Icon className="h-6 w-6" aria-hidden="true" style={{ color: "#d4af37" }} />
            <h2 className="legz-h3 mt-3">{title}</h2>
            <p className="legz-muted mt-1 text-sm leading-relaxed">{body}</p>
          </Link>
        ))}
      </section>

      <div className="mt-6">
        <ShopInfoCard turnaround={status.data?.turnaround} />
      </div>

      <section aria-labelledby="popular-h" className="mt-8">
        <h2 id="popular-h" className="legz-h2">Popular questions</h2>
        <div className="mt-4">
          <FaqList items={faqs.slice(0, 4)} openFirst />
        </div>
        <Link href="/faq" className="legz-btn legz-btn--secondary mt-4 min-h-11">See all questions</Link>
      </section>

      <ContactCta />
    </HelpShell>
  );
}
