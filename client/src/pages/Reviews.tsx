import { useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BRAND } from "@shared/brand";
import { BrandName } from "@/components/legz/BrandName";
import { StoreShell } from "@/components/legz/StoreShell";

function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} out of 5 stars`} className="text-amber-500 tracking-tight">
      {"★".repeat(rating)}<span className="text-muted-foreground/40">{"★".repeat(5 - rating)}</span>
    </span>
  );
}

export default function Reviews() {
  const { data, isLoading } = trpc.ops.reviewsPublic.useQuery();
  const [orderRef, setOrderRef] = useState("");
  const [email, setEmail] = useState("");
  const [items, setItems] = useState<Array<{ orderItemId: number; productId: number; productName: string }>>([]);
  const [orderItemId, setOrderItemId] = useState<number | null>(null);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const findItems = trpc.ops.reviewItems.useMutation({
    onSuccess: (r) => { setItems(r.items as any); setOrderItemId(r.items[0]?.orderItemId ?? null); setError(""); },
    onError: (e) => { setItems([]); setError(e.message); },
  });
  const submit = trpc.ops.reviewSubmit.useMutation({
    onSuccess: (r) => { setMessage(r.message); setError(""); setBody(""); setTitle(""); },
    onError: (e) => setError(e.message),
  });

  const summary = data?.summary;
  return (
    <StoreShell>
    <main className="bg-background p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <header className="flex items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold"><BrandName variant="and" /> — Reviews</h1>
          <p className="text-muted-foreground">{BRAND.tagline}. Every review here is from a verified delivered order and approved by the owner — no fake reviews, ever.</p>
          {summary && summary.count > 0 ? (
            <p className="mt-1"><Stars rating={Math.round(summary.average ?? 0)} /> <b>{summary.average}</b> average from {summary.count} verified review{summary.count === 1 ? "" : "s"}</p>
          ) : null}
        </div>
      </header>

      {isLoading && <p>Loading reviews…</p>}
      {data && data.reviews.length === 0 && (
        <Card className="p-6 text-center">
          <p className="text-lg font-medium">No reviews yet.</p>
          <p className="text-muted-foreground mt-1">Be the first — if your order has been delivered, share how it turned out below.</p>
        </Card>
      )}
      <div className="space-y-3">
        {(data?.reviews ?? []).map((r: any) => (
          <Card key={r.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Stars rating={r.rating} />
              {r.title && <span className="font-semibold">{r.title}</span>}
              {r.featured && <span className="text-xs font-semibold">⭐ Featured</span>}
            </div>
            <p className="mt-2 whitespace-pre-wrap">{r.body}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {r.displayName} · Verified delivered order
              {r.productName && <> · {r.productId
                ? <Link href={`/products/${r.productId}`} className="underline inline-flex min-h-11 items-center">{r.productName}</Link>
                : r.productName}</>}
              {r.createdAt && <> · {new Date(r.createdAt).toLocaleDateString()}</>}
            </p>
          </Card>
        ))}
      </div>

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold text-lg">Write a review</h2>
        <p className="text-sm text-muted-foreground">
          Reviews are tied to a delivered order — enter your order number and the email used at checkout.
          One review per order item. Reviews appear after owner approval.
        </p>
        <div className="flex flex-wrap gap-2">
          <Input className="w-48 min-h-11" placeholder="Order number" aria-label="Order number" value={orderRef} onChange={(e) => setOrderRef(e.target.value)} />
          <Input className="w-64 min-h-11" placeholder="Checkout email" type="email" aria-label="Checkout email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button variant="outline" className="min-h-11" disabled={!orderRef || !email || findItems.isPending}
            onClick={() => findItems.mutate({ orderRef, email })}>Find my order items</Button>
        </div>
        {items.length > 0 && (
          <>
            <label className="block text-sm">Item
              <select className="ml-2 min-h-11 border rounded px-2 py-1 bg-background" value={orderItemId ?? ""}
                onChange={(e) => setOrderItemId(Number(e.target.value))}>
                {items.map((i) => <option key={i.orderItemId} value={i.orderItemId}>{i.productName}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-1" role="group" aria-label="Your rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} star${n === 1 ? "" : "s"}`} aria-pressed={rating === n}
                  className={`min-h-11 min-w-11 text-2xl ${n <= rating ? "text-amber-500" : "text-muted-foreground/40"}`}>★</button>
              ))}
              <span className="text-sm text-muted-foreground ml-2">{rating} / 5</span>
            </div>
            <Input placeholder="Headline (optional)" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            <textarea className="w-full min-h-11 border rounded p-2 bg-background" rows={4} maxLength={2000}
              placeholder="How did it turn out? Fit, print quality, turnaround…" value={body}
              onChange={(e) => setBody(e.target.value)} />
            <Input placeholder="Display name (optional)" value={displayName} maxLength={100}
              onChange={(e) => setDisplayName(e.target.value)} />
            <Button className="min-h-11" disabled={!orderItemId || body.trim().length < 10 || submit.isPending}
              onClick={() => orderItemId && submit.mutate({
                orderRef, email, orderItemId, rating,
                title: title || undefined, body, displayName: displayName || undefined,
              })}>Submit for approval</Button>
          </>
        )}
        {message && <p className="text-sm font-medium">{message}</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </Card>
    </main>
    </StoreShell>
  );
}
