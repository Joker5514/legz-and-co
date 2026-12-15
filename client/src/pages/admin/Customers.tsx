import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import AdminLayout from "@/components/AdminLayout";
import { trpc } from "@/lib/trpc";
import { formatCents } from "@/components/admin/StatusLabel";

/** H6: customers from the database (was hard-coded sample people). */
export default function AdminCustomers() {
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const PAGE = 50;
  const { data, isLoading, error } = trpc.admin.customers.useQuery({ search: search || undefined, limit: PAGE, offset });
  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold mb-1">Customers</h1>
          <p className="text-muted-foreground">People with an account. Spend is net of refunds.</p>
        </div>
        <div className="max-w-md">
          <Label htmlFor="cust-search">Search by name or email</Label>
          <Input id="cust-search" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} className="mt-1 min-h-11" />
        </div>
        {isLoading ? <p className="text-muted-foreground">Loading…</p>
          : error ? <p className="text-destructive">Couldn't load customers: {error.message}</p>
          : !data?.length ? <Card><CardContent className="pt-6 text-muted-foreground">{search ? "No customers match \u201c" + search + "\u201d." : offset ? "No more customers." : "No customers yet."}</CardContent></Card>
          : (
            <ul className="space-y-2">
              {data.map((c) => (
                <li key={c.id} className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold">{c.name ?? "Unnamed customer"}</span>
                    <span>{c.orderCount} order{c.orderCount === 1 ? "" : "s"} · {formatCents(c.netSpentCents)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground break-all">{c.email ?? "No email"}{c.phone ? " · " + c.phone : ""}</p>
                </li>
              ))}
            </ul>
          )}
        <div className="flex gap-2">
          <Button variant="outline" className="min-h-11" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
          <Button variant="outline" className="min-h-11" disabled={(data?.length ?? 0) < PAGE} onClick={() => setOffset(offset + PAGE)}>Next</Button>
        </div>
      </div>
    </AdminLayout>
  );
}
