import { useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AdminLayout from "@/components/AdminLayout";
import { trpc } from "@/lib/trpc";

const PAGE = 50;

/** H6: audit log from the auditLogs table (was hard-coded sample entries). */
export default function AdminAuditLogs() {
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const actions = trpc.admin.auditLogActions.useQuery();
  const { data, isLoading, error, isPlaceholderData } = trpc.admin.auditLogs.useQuery({ limit: PAGE, offset, search: search || undefined, action: action || undefined },
    // Keep the current rows while the next search runs (no "Loading…" flash per keystroke).
    { placeholderData: keepPreviousData });
  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold mb-1">Audit log</h1>
          <p className="text-muted-foreground">Recorded actions, newest first.</p>
        </div>
        <div className="flex flex-wrap gap-4 items-end">
          <div className="max-w-sm flex-1">
            <Label htmlFor="audit-search">Search action or entity</Label>
            <Input id="audit-search" maxLength={100} value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} className="mt-1 min-h-11" />
          </div>
          <div>
            <Label htmlFor="audit-action">Action</Label>
            <select id="audit-action" value={action} onChange={(e) => { setAction(e.target.value); setOffset(0); }}
              className="mt-1 block min-h-11 rounded-md border border-border bg-background px-3">
              <option value="">All actions</option>
              {(actions.data ?? []).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
        </div>
        {isLoading ? <p className="text-muted-foreground">Loading…</p>
          : error ? <p className="text-destructive">Couldn't load the audit log: {error.message}</p>
          : !data?.length ? <Card><CardContent className="pt-6 text-muted-foreground">No entries{search || action ? " match these filters" : offset ? " on this page" : " yet"}.</CardContent></Card>
          : (
            <ul className="space-y-2">
              {data.map((l: any) => (
                <li key={l.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold">{l.action}</span>
                    <span className="text-muted-foreground">{new Date(l.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-muted-foreground">{l.entityType}{l.entityId ? " #" + l.entityId : ""} · user {l.userId}</p>
                  {l.changes != null && (
                    <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2 text-xs">{typeof l.changes === "string" ? l.changes : JSON.stringify(l.changes, null, 2)}</pre>
                  )}
                </li>
              ))}
            </ul>
          )}
        <div className="flex gap-2">
          <Button variant="outline" className="min-h-11" disabled={offset === 0 || isPlaceholderData} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</Button>
          <Button variant="outline" className="min-h-11" disabled={isPlaceholderData || (data?.length ?? 0) < PAGE} onClick={() => setOffset(offset + PAGE)}>Older</Button>
        </div>
      </div>
    </AdminLayout>
  );
}
