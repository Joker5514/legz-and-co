/** Owner-only banner. Demo/mock data is never presented as live store data. */
export function DemoBanner({ persistence, paymentMode }: { persistence?: string | null; paymentMode?: string | null }) {
  const demoData = persistence === "memory-demo";
  const demoPay = paymentMode === "demo";
  if (!demoData && !demoPay) return null;
  return (
    <aside className="legz-demo-banner" role="status">
      <strong>Demo data.</strong>{" "}
      {demoData && "This command center is using in-memory sample records, not the live store database. "}
      {demoPay && "Payments are in demo mode, so no card is charged."}
    </aside>
  );
}

export default DemoBanner;
