import { trpc } from "@/lib/trpc";

/**
 * Store banner from owner.storeStatus only: the owner's real sale banner
 * (when she turned it on with text) and a plain paused/not-open notice.
 * No placeholder dates, thresholds or sale claims (conew banner mismatch).
 */
export function CutoffBanner() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const s = status.data;
  if (!s) return null;
  if (s.saleBanner?.enabled && s.saleBanner.text) {
    return <aside className="legz-cutoff" aria-label="Store announcement">{s.saleBanner.text}</aside>;
  }
  if (!s.acceptingOrders) {
    return (
      <aside className="legz-cutoff" role="status" aria-label="Store status">
        {s.message} You can still look around — checkout opens when the store does.
      </aside>
    );
  }
  return null;
}
export default CutoffBanner;
