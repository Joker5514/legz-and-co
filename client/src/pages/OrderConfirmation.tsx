import { Link, useRoute } from "wouter";
import { CheckCircle2, Circle, Hourglass, Loader2, RotateCcw, SearchX, XCircle } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { ResumePaymentButton } from "@/components/ResumePaymentButton";
import { CheckoutStepper } from "@/components/legz/CheckoutStepper";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";
import { Placeholder } from "@/components/legz/Placeholder";
import { Reveal } from "@/components/legz/Reveal";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { GoldLegzText } from "@/components/legz/BrandName";
import { TeeStage } from "@/components/legz/TeeStage";
import { Tilt } from "@/components/legz/Tilt";
import { paymentView, progressSteps } from "./orderConfirmationState";

const ICONS = { check: CheckCircle2, hourglass: Hourglass, circle: Circle, x: XCircle, refund: RotateCcw };
const TONE: Record<string, string> = { ok: "legz-badge--ok", warn: "legz-badge--warn", neutral: "", bad: "legz-badge--bad", info: "legz-badge--info" };

/**
 * Order confirmation (mockup c07). Shows the order's REAL payment state from
 * payment.getPaymentStatus (paymentStatus, refundedCents). Arriving here from
 * Square's redirect is never treated as proof of payment (M8).
 */
export default function OrderConfirmation() {
  const [, params] = useRoute("/order-confirmation/:id");
  const orderId = Number(params?.id);
  const valid = Number.isInteger(orderId) && orderId > 0;
  const status = trpc.payment.getPaymentStatus.useQuery(
    { orderId },
    {
      enabled: valid,
      retry: false,
      // Square redirects here before its webhook lands; poll briefly while awaiting.
      refetchInterval: (q) => (q.state.data?.paymentStatus === "awaiting_payment" ? 4000 : false),
    }
  );
  // Order number, email and total are nice-to-have; payment state never depends on them.
  const order = trpc.orders.getById.useQuery({ id: orderId }, { enabled: valid, retry: false });

  const s = status.data;
  const o = order.data;
  const totalCents = decimalToCents(o?.total ?? null);

  let content: React.ReactNode;
  if (!valid) {
    content = <div className="legz-card"><EmptyState headingLevel={1} icon={SearchX} title="Order not found" body="Check the link in your receipt, or open My Orders." action={<Link href="/orders" className="legz-btn legz-btn--secondary">My orders</Link>} /></div>;
  } else if (!s && status.isLoading) {
    content = (
      <div className="legz-card flex min-h-[320px] items-center justify-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">Checking your order…</span>
      </div>
    );
  } else if (!s) {
    // Only when nothing is loaded; a failed background refetch keeps the last good status.
    content = <div className="legz-card"><ErrorState headingLevel={1} title="We couldn't load this order" body="Sign in with the account you ordered with, or check My Orders." onRetry={() => void status.refetch()} retrying={status.isFetching} /></div>;
  } else {
    const v = paymentView(s);
    const Icon = ICONS[v.icon];
    const canResume = s.paymentStatus === "unpaid" && s.mode !== "demo" && !s.paymentsPaused && s.status === "pending";
    content = (
      <>
        <Reveal i={1} solid as="section" aria-labelledby="conf-h">
          <Tilt max={4} className="legz-card flex flex-col items-center gap-4 px-5 py-10 text-center sm:px-8">
          {v.showProgress && <TeeStage size="lg" interactive className="legz-z" />}
          <div role="status" aria-live="polite" className="flex flex-col items-center gap-4">
            <span className={"legz-badge legz-badge--lg " + TONE[v.tone]} data-payment={s.paymentStatus}>
              <Icon className="h-4 w-4" aria-hidden="true" /> {v.badge}
            </span>
            <h1 id="conf-h" className="legz-h2 legz-gradient-text">{v.title}</h1>
          </div>
          <p className="legz-muted max-w-xl">{v.body}</p>
          <p className="legz-muted">
            Order <b style={{ color: "var(--gold-400)" }}>{o?.orderNumber ?? "#" + orderId}</b>
            {o?.contactEmail && <> · Receipt sent to {o.contactEmail}</>}
          </p>
          {s.refundedCents > 0 && (
            <p className="text-sm">
              Refunded: <MoneyText cents={s.refundedCents} className="font-semibold" />
            </p>
          )}
          {v.showProgress && s.status !== "cancelled" && s.status !== "refunded" && (
            <>
              <CheckoutStepper steps={progressSteps(s.status)} label="Order progress" className="justify-center my-2" />
              <p className="text-sm legz-muted">
                Estimated delivery:{" "}
                {/* TODO(owner): delivery estimate (date range) shown after payment. */}
                <Placeholder>DATE RANGE</Placeholder>
              </p>
            </>
          )}
          <div className="mt-2 flex flex-col items-center gap-3">
            {canResume && <ResumePaymentButton orderId={orderId} />}
            <Link href={"/orders/" + orderId} className="legz-btn legz-btn--primary">Track this order</Link>
            <Link href="/products" className="legz-link text-sm inline-flex min-h-11 items-center">Continue shopping</Link>
          </div>
        </Tilt>
        </Reveal>

        <Reveal i={2} as="section" className="legz-card mt-5 flex flex-col gap-3" aria-labelledby="next-h">
          <h2 id="next-h" className="legz-h3">What happens next</h2>
          <ol className="flex list-decimal flex-col gap-2 pl-5 legz-muted">
            <li>Once payment is confirmed, your order goes into production.</li>
            <li>You'll see every status change on your order page.</li>
            <li>
              Turnaround and shipping times:{" "}
              {/* TODO(owner): production turnaround and shipping times - not stated until the owner sets them. */}
              <Placeholder>set by the owner</Placeholder>
            </li>
          </ol>
          {totalCents !== null && (
            <div className="mt-1 flex items-baseline justify-between border-t pt-3" style={{ borderColor: "var(--line-700)" }}>
              <span className="font-semibold">Order total</span>
              <MoneyText cents={totalCents} className="text-lg font-bold" />
            </div>
          )}
        </Reveal>
      </>
    );
  }

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-8 sm:px-10 sm:pt-10">{content}</main>
      <footer className="mt-8 border-t py-8 text-[13px] legz-faint" style={{ borderColor: "var(--line-700)" }}>
        <div className="mx-auto flex max-w-[1280px] flex-wrap justify-between gap-4 px-4 sm:px-10">
          <span><GoldLegzText text="Legz & Co." /> · Custom apparel &amp; design · Made to order</span>
          <span>
            {/* TODO(owner): public contact email and phone. */}
            Contact: <Placeholder>email — owner provides</Placeholder> <Placeholder>phone — owner provides</Placeholder>
          </span>
          <span>
            {/* TODO(owner): returns policy and shipping policy pages. */}
            Returns policy <Placeholder>owner writes</Placeholder> · Shipping policy <Placeholder>owner confirms</Placeholder>
          </span>
        </div>
      </footer>
    </div>
  );
}
