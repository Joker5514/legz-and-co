import { Link } from "wouter";
import { EmptyState } from "@/components/legz/EmptyState";
import { StoreHeader } from "@/components/legz/StoreHeader";

/** Honest not-configured state replacing fake Analytics/Marketplace/
 * Loyalty/Referral/Spinner surfaces. No stats, rewards or mock rows. */
export default function NotConfigured({ title = "Not set up yet" }: { title?: string }) {
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-10 sm:px-10">
        <div className="legz-card">
          <EmptyState headingLevel={1} title={title}
            body="This part of the store isn't turned on, so there's nothing real to show here yet. No points, prizes or numbers are being counted."
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Link href="/products" className="legz-btn legz-btn--primary">Shop the collection</Link>
                <Link href="/support" className="legz-btn legz-btn--secondary">Get help</Link>
              </div>
            } />
        </div>
      </main>
    </div>
  );
}
