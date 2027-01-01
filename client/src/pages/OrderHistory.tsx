import { Link } from "wouter";
import { Loader2, Package } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { SignInCta } from "@/components/legz/SignInCta";
import { decimalToCents } from "@/components/legz/money";

export const orderStageLabel = (status: string | null | undefined, paymentStatus?: string | null) =>
  ({
    pending: paymentStatus === "awaiting_payment" ? "Awaiting payment" : paymentStatus === "paid" ? "Paid — queued" : "Not paid yet",
    confirmed: "Paid — queued for making",
    processing: "Being made",
    shipped: "Shipped / ready",
    delivered: "Completed",
    cancelled: "Cancelled",
    refunded: "Refunded",
  } as Record<string, string>)[status ?? "pending"] ?? (status ?? "Unknown");

/** My orders: real status lookup (no fake carrier tracking). */
export default function OrderHistory() {
  const query = trpc.orders.list.useQuery(undefined, { retry: false });
  const orders = query.data ?? [];
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-8 sm:px-10">
        <h1 className="legz-h1 legz-gradient-text">My orders</h1>
        {query.isLoading ? (
          <div className="flex min-h-[30vh] items-center justify-center" role="status">
            <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="sr-only">Loading your orders…</span>
          </div>
        ) : query.error && !query.data ? (
          <div className="legz-card mt-6">
            {(query.error as any)?.data?.code === "UNAUTHORIZED" ? (
              <EmptyState icon={Package} title="Sign in to see your orders"
                body="Orders are saved to your account."
                action={<SignInCta label="Sign in" />} />
            ) : (
              <ErrorState title="We couldn't load your orders" body="Check your connection and try again."
                onRetry={() => void query.refetch()} retrying={query.isFetching} />
            )}
          </div>
        ) : orders.length === 0 ? (
          <div className="legz-card mt-6">
            <EmptyState icon={Package} title="No orders yet"
              body="When you order, payment and making/shipping status will show up here."
              action={<Link href="/products" className="legz-btn legz-btn--primary">Shop the collection</Link>} />
          </div>
        ) : (
          <ul className="mt-6 space-y-4">
            {orders.map((o: any) => (
              <li key={o.id} className="legz-card flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">Order {o.orderNumber}</h2>
                  <p className="text-sm legz-muted">
                    {new Date(o.createdAt).toLocaleDateString()} · {orderStageLabel(o.status, o.paymentStatus)}
                  </p>
                </div>
                <p className="text-xl font-bold"><MoneyText cents={decimalToCents(o.total)} fallback="—" /></p>
                <Link href={"/orders/" + o.id} className="legz-btn legz-btn--secondary legz-btn--sm">
                  Track / details<span className="sr-only"> for order {o.orderNumber}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <StoreFooter />
    </div>
  );
}
