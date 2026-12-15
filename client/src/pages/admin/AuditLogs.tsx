import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import AdminLayout from "@/components/AdminLayout";
import { trpc } from "@/lib/trpc";

const PAGE = 50;

/** H6: audit log from the auditLogs table (was hard-coded sample entries). */
export default function AdminAuditLogs() {
  const [offset, setOffset] = useState(0);
  const { data, isLoading, error } = trpc.admin.auditLogs.useQuery({ limit: PAGE, offset });
  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold mb-1">Audit log</h1>
          <p className="text-muted-foreground">Recorded actions, newest first.</p>
        </div>
        {isLoading ? <p className="text-muted-foreground">Loading…</p>
          : error ? <p className="text-destructive">Couldn't load the audit log: {error.message}</p>
          : !data?.length ? <Card><CardContent className="pt-6 text-muted-foreground">No entries{offset ? " on this page" : " yet"}.</CardContent></Card>
          : (
            <ul className="space-y-2">
              {data.map((l: any) => (
                <li key={l.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold">{l.action}</span>
                    <span className="text-muted-foreground">{new Date(l.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-muted-foreground">{l.entityType}{l.entityId ? " #" + l.entityId : ""} · user {l.userId}</p>
                </li>
              ))}
            </ul>
          )}
        <div className="flex gap-2">
          <Button variant="outline" className="min-h-11" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</Button>
          <Button variant="outline" className="min-h-11" disabled={(data?.length ?? 0) < PAGE} onClick={() => setOffset(offset + PAGE)}>Older</Button>
        </div>
      </div>
    </AdminLayout>
  );
}
