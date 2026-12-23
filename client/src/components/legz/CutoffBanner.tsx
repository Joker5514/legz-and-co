import { Placeholder } from "./Placeholder";

/**
 * Holiday order-cutoff banner. Every value is the owner's call, so it renders
 * placeholders until the owner supplies them.
 */
export function CutoffBanner() {
  return (
    <aside className="legz-cutoff" aria-label="Delivery notice">
      {/* TODO(owner): holiday order-by date for Christmas delivery. */}
      Christmas delivery: order by <Placeholder>DATE — owner sets</Placeholder>
      <span aria-hidden="true"> · </span>
      {/* TODO(owner): confirm the free-shipping threshold to advertise (server/pricing.ts is what is charged). */}
      Free shipping over <Placeholder>threshold — owner confirms</Placeholder>
    </aside>
  );
}

export default CutoffBanner;
