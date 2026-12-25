import { trpc } from "@/lib/trpc";
import { ContactCta, FaqList, HelpShell, LegzGold, buildFaqs } from "./helpShared";

/** /faq — frequently asked questions, answered from current shop info. */
export default function Faq() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  return (
    <HelpShell
      eyebrow="FAQ"
      title={<>Questions, answered by <LegzGold /></>}
      intro="Turnaround, pickup, local delivery, rush orders, and personalization — straight answers from the shop. Anything not covered here, message us to confirm."
    >
      <div className="mt-6">
        <FaqList items={buildFaqs(status.data?.turnaround)} openFirst />
      </div>
      <ContactCta />
    </HelpShell>
  );
}
