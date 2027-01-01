import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { CONEW_CATALOG } from "@shared/conewCatalog";
import {
  TRYON_CONSENT_TEXT,
  TRYON_DEMO_LABEL,
  TRYON_PRIVACY_TEXT,
  TRYON_SIZES,
  TRYON_STOCK_POSES,
  clampTryOnOverlay,
  defaultTryOnOverlay,
  validateTryOnPhoto,
  type TryOnOverlay,
  type TryOnSize,
} from "@shared/tryOn";

/**
 * Virtual Try-On (plugin: virtual_try_on, OFF by default — Owner switches
 * it on in Modules; AUTO = customers, DRAFT = owner preview).
 *
 * Demo mode (no AI provider plugged in): the garment is overlaid on the
 * customer's photo entirely in their browser — the photo is never
 * uploaded or stored — and labeled a demo, never an AI render.
 * AI mode (provider env set server-side): signed-in customers send the
 * photo for generation only; result labeled approximate.
 */

function stockPoseSvg(poseId: string): string {
  const headY = poseId === "close" ? 90 : 70;
  const shoulderY = poseId === "close" ? 190 : 150;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
  <rect width="600" height="800" fill="#17130c"/>
  <circle cx="300" cy="${headY}" r="52" fill="#c9a86a"/>
  <path d="M300 ${shoulderY} c-95 0 -150 45 -160 130 l-14 300 h348 l-14 -300 c-10 -85 -65 -130 -160 -130z" fill="#3a3226"/>
  <text x="300" y="760" fill="#d4af37" font-family="sans-serif" font-size="22" text-anchor="middle">Stock model pose</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export default function VirtualTryOn() {
  const status = trpc.plugins.virtualTryOn.status.useQuery(undefined, { retry: false });
  const { isAuthenticated } = useAuth();
  const generate = trpc.plugins.virtualTryOn.generate.useMutation();

  const initialSlug = useMemo(() => {
    const q = new URLSearchParams(window.location.search).get("product");
    return CONEW_CATALOG.some((p) => p.slug === q) ? (q as string) : CONEW_CATALOG[0]?.slug ?? "";
  }, []);
  const [slug, setSlug] = useState(initialSlug);
  const product = CONEW_CATALOG.find((p) => p.slug === slug) ?? CONEW_CATALOG[0];
  const [size, setSize] = useState<TryOnSize>("M");
  const [color, setColor] = useState("");
  const [personKind, setPersonKind] = useState<"upload" | "stock">("stock");
  const [poseId, setPoseId] = useState(TRYON_STOCK_POSES[0].id);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [overlay, setOverlay] = useState<TryOnOverlay>(() => defaultTryOnOverlay("M"));
  const [aiImageUrl, setAiImageUrl] = useState<string | null>(null);
  const [resultLabel, setResultLabel] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  const mode = status.data?.mode;
  const aiConfigured = status.data?.aiConfigured === true;
  const personSrc = personKind === "upload" ? photoUrl : stockPoseSvg(poseId);

  function onPhoto(file: File | undefined) {
    if (!file) return;
    const err = validateTryOnPhoto({ mimeType: file.type, byteLength: file.size });
    if (err) { toast.error(err); return; }
    setPhotoFile(file);
    setPhotoUrl(URL.createObjectURL(file));
    setAiImageUrl(null);
    setResultLabel(null);
  }

  async function onGenerate() {
    if (!product) return;
    if (personKind === "upload" && !photoFile) { toast.error("Add your photo first, or pick a model pose."); return; }
    if (!consent) { toast.error("Please tick the permission box first."); return; }
    setAiImageUrl(null);
    // Demo mode: composite is already live in the browser; nothing uploads.
    // Still call the server gate when signed in so the toggle/cap are real.
    if (!isAuthenticated) {
      setResultLabel(TRYON_DEMO_LABEL + " Sign in to save previews and use AI try-on when it's switched on.");
      return;
    }
    try {
      let person: { kind: "upload"; mimeType: string; base64: string } | { kind: "stock"; poseId: string };
      if (personKind === "stock") {
        person = { kind: "stock", poseId };
      } else if (aiConfigured) {
        // Only in AI mode does the photo leave the browser, for generation only.
        const buf = await photoFile!.arrayBuffer();
        let binary = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
        person = { kind: "upload", mimeType: photoFile!.type, base64: btoa(binary) };
      } else {
        // Demo: send no photo bytes at all — stock-shaped gate check only.
        person = { kind: "stock", poseId: TRYON_STOCK_POSES[0].id };
      }
      const result = await generate.mutateAsync({
        garmentName: product.name,
        garmentImageUrl: product.imageUrl,
        size,
        color: color || undefined,
        consent,
        person,
      });
      setAiImageUrl(result.imageUrl);
      setResultLabel(result.label);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try-on preview failed — try again.");
    }
  }

  async function onDownload() {
    if (aiImageUrl) { window.open(aiImageUrl, "_blank", "noopener"); return; }
    if (!personSrc || !product) return;
    const canvas = document.createElement("canvas");
    canvas.width = 900; canvas.height = 1200;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
      const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = src;
    });
    try {
      const person = await load(personSrc);
      ctx.drawImage(person, 0, 0, canvas.width, canvas.height);
      const garment = await load(product.imageUrl);
      const o = clampTryOnOverlay(overlay);
      const w = (o.widthPct / 100) * canvas.width;
      const h = w * (garment.naturalHeight / Math.max(1, garment.naturalWidth));
      ctx.globalAlpha = o.opacity;
      ctx.drawImage(garment, (o.centerXPct / 100) * canvas.width - w / 2, (o.topPct / 100) * canvas.height, w, h);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(0, canvas.height - 44, canvas.width, 44);
      ctx.fillStyle = "#fff"; ctx.font = "20px sans-serif";
      ctx.fillText("Demo preview — fit and colors approximate", 16, canvas.height - 16);
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `legz-try-on-${product.slug}-${size}.png`;
      a.click();
    } catch {
      toast.error("Couldn't build the download — take a screenshot instead.");
    }
  }

  const selectClass = "flex min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-5xl px-4 pb-16">
        <section className="py-10 text-center">
          <p className="legz-eyebrow">Legz &amp; Co</p>
          <h1 className="legz-h1 legz-gradient-text mt-3">Virtual Try-On</h1>
          <p className="legz-muted mx-auto mt-4 max-w-2xl leading-relaxed">
            See a design on you before you order. Pick a garment, add your photo
            or use a model pose, choose your size, and line it up.
          </p>
          <p className="legz-muted mx-auto mt-2 max-w-2xl text-sm">{TRYON_PRIVACY_TEXT}</p>
        </section>

        {status.isLoading ? (
          <p className="legz-muted text-center" role="status">Loading try-on…</p>
        ) : mode === "OFF" || !mode ? (
          <div className="legz-card mx-auto max-w-xl text-center" role="status">
            <h2 className="legz-display text-xl">Try-on isn't switched on yet</h2>
            <p className="legz-muted mt-2">The owner can turn Virtual Try-On on in Modules. Meanwhile, browse the designs and check sizes on each product page.</p>
            <Link href="/products" className="legz-btn legz-btn--primary mt-4 inline-flex">Browse designs</Link>
          </div>
        ) : (
          <>
            {mode === "DRAFT" && (
              <p className="legz-card mb-6 text-sm" role="status"><strong>Owner preview (DRAFT).</strong> Customers don't see try-on until it's set to AUTO in Modules.</p>
            )}
            {!aiConfigured && (
              <p className="legz-card mb-6 text-sm" role="status"><strong>Demo preview.</strong> {TRYON_DEMO_LABEL}. AI renders switch on when the developer plugs in a provider — no fake AI here.</p>
            )}
            <div className="grid gap-8 md:grid-cols-2">
              <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
                <label>Garment
                  <select aria-label="Garment" className={selectClass} value={slug} onChange={(e) => { setSlug(e.target.value); setAiImageUrl(null); }}>
                    {CONEW_CATALOG.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label>Size
                    <select aria-label="Size" className={selectClass} value={size} onChange={(e) => { const s = e.target.value as TryOnSize; setSize(s); setOverlay((o) => ({ ...o, widthPct: defaultTryOnOverlay(s).widthPct })); }}>
                      {TRYON_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label>Color (if offered)
                    <input aria-label="Color" className={selectClass} value={color} onChange={(e) => setColor(e.target.value)} placeholder="e.g. black" maxLength={60} />
                  </label>
                </div>
                <fieldset>
                  <legend className="font-semibold">Your photo or a model pose</legend>
                  <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Person source">
                    <button type="button" className={"legz-btn legz-btn--sm min-h-11 " + (personKind === "stock" ? "" : "legz-btn--ghost")} aria-pressed={personKind === "stock"} onClick={() => setPersonKind("stock")}>Model pose</button>
                    <button type="button" className={"legz-btn legz-btn--sm min-h-11 " + (personKind === "upload" ? "" : "legz-btn--ghost")} aria-pressed={personKind === "upload"} onClick={() => setPersonKind("upload")}>My photo</button>
                  </div>
                  {personKind === "stock" ? (
                    <select aria-label="Model pose" className={selectClass + " mt-3"} value={poseId} onChange={(e) => setPoseId(e.target.value)}>
                      {TRYON_STOCK_POSES.map((p) => <option key={p.id} value={p.id}>{p.label} — {p.description}</option>)}
                    </select>
                  ) : (
                    <input aria-label="Upload your photo" type="file" accept="image/jpeg,image/png,image/webp" className="mt-3 block w-full text-sm"
                      onChange={(e) => onPhoto(e.target.files?.[0])} />
                  )}
                  <p className="legz-muted mt-2 text-sm">JPG, PNG, or WebP, up to 5 MB. Front-facing, waist-up photos line up best.</p>
                </fieldset>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
                  <span>{TRYON_CONSENT_TEXT}. No face-swapping other people.</span>
                </label>
                <div style={{ display: "grid", gap: 8 }}>
                  {([
                    ["Garment width", "widthPct", 20, 110],
                    ["Side to side", "centerXPct", 0, 100],
                    ["Up and down", "topPct", -10, 80],
                  ] as const).map(([label, key, lo, hi]) => (
                    <label key={key} className="text-sm">{label}
                      <input aria-label={label} type="range" min={lo} max={hi} value={overlay[key]}
                        onChange={(e) => setOverlay((o) => clampTryOnOverlay({ ...o, [key]: Number(e.target.value) }))}
                        className="w-full" />
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="legz-btn legz-btn--primary legz-btn--lg min-h-11" disabled={generate.isPending} onClick={onGenerate}>
                    {generate.isPending ? "Making your preview…" : aiConfigured ? "Generate AI preview" : "Show my preview"}
                  </button>
                  <button type="button" className="legz-btn legz-btn--ghost legz-btn--lg min-h-11" onClick={onDownload}>Download preview</button>
                </div>
                {!isAuthenticated && <p className="legz-muted text-sm">You're previewing as a guest — your photo stays on this device. Sign in to use AI try-on when it's on.</p>}
              </div>

              <div>
                <div ref={frameRef} className="relative mx-auto w-full max-w-[480px] overflow-hidden rounded-2xl" style={{ aspectRatio: "3/4", border: "1px solid rgba(212,175,55,.4)", background: "#17130c" }}>
                  {aiImageUrl ? (
                    <img src={aiImageUrl} alt={`AI try-on preview of ${product?.name ?? "garment"} in size ${size}`} className="h-full w-full object-cover" />
                  ) : (
                    <>
                      {personSrc && <img src={personSrc} alt={personKind === "upload" ? "Your uploaded photo" : "Stock model pose"} className="absolute inset-0 h-full w-full object-cover" />}
                      {product && (
                        <img src={product.imageUrl} alt={product.name} className="absolute"
                          style={{
                            width: `${overlay.widthPct}%`,
                            left: `${overlay.centerXPct}%`,
                            top: `${overlay.topPct}%`,
                            transform: "translateX(-50%)",
                            opacity: overlay.opacity,
                            mixBlendMode: "normal",
                            borderRadius: 12,
                          }} />
                      )}
                    </>
                  )}
                  <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-1 text-xs text-white">
                    {aiImageUrl ? "AI preview — fit/colors approximate" : "Demo preview — not an AI render"}
                  </span>
                </div>
                <p className="legz-muted mt-3 text-center text-sm" role="status">
                  {resultLabel ?? `${product?.name ?? ""} · Size ${size}${color ? ` · ${color}` : ""} — drag the sliders to line the garment up.`}
                </p>
                {product && (
                  <p className="mt-2 text-center">
                    <Link href={`/products/preview-${product.slug}`} className="legz-btn legz-btn--ghost legz-btn--sm min-h-11">View this design</Link>
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </main>
      <StoreFooter />
    </div>
  );
}
