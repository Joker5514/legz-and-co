import { useState } from "react";
import { Link } from "wouter";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { LegzWordmark } from "@/components/legz/BrandName";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { loadHandoff } from "@/lib/designHandoff";

/**
 * Text-bar shirt design studio (plugin: design_studio, OFF by default).
 * The generate button calls the provider adapter through the plugins router.
 * While the provider is unconfigured the server returns PRECONDITION_FAILED
 * and this page shows an honest not-configured state — it never renders a
 * fake preview. A real preview must pass the spelling read-back QA gate
 * before "Save to cart" unlocks.
 */

const STYLES = ["bold-slogan", "vintage", "minimal", "retro", "streetwear"] as const;
const SIZES = ["S", "M", "L", "XL", "2XL"] as const;
const PLACEMENTS = ["front-center", "front-left-chest", "back-center"] as const;
const SHIRT_COLORS = ["black", "white", "navy", "red", "gray", "pink"] as const;

// Exact logo LEGZ crop for the Legz word in headings.
const Legz = LegzWordmark;

type Preview = {
  imageUrl: string;
  transparentPngUrl: string;
  spellingReadback: string;
  qaStatus: "pending" | "pass" | "fail";
  provider: string;
};

export default function DesignStudio() {
  // Design/prompt carried over from the AI generator or design chat —
  // previously dropped on navigation. Prompt prefills the description;
  // exact shirt words are never guessed from it.
  const [handoff] = useState(() => loadHandoff(window.location.search));
  const [prompt, setPrompt] = useState(handoff.prompt ?? "");
  const [exactText, setExactText] = useState("");
  const [style, setStyle] = useState<(typeof STYLES)[number]>("bold-slogan");
  const [size, setSize] = useState<(typeof SIZES)[number]>("M");
  const [shirtColor, setShirtColor] = useState<string>("black");
  const [placement, setPlacement] = useState<(typeof PLACEMENTS)[number]>("front-center");
  const [productId, setProductId] = useState("");
  const [nameOnIt, setNameOnIt] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notConfigured, setNotConfigured] = useState<string | null>(null);

  const studioStatus = trpc.plugins.designStudio.status.useQuery(undefined, { retry: false });
  const generationAvailable = studioStatus.data?.available === true;
  const generate = trpc.plugins.designStudio.generate.useMutation();
  const saveToCart = trpc.plugins.designStudio.saveToCart.useMutation();

  const request = { prompt, exactText, style, size, shirtColor, placement };
  const spellingMatches =
    preview !== null &&
    preview.spellingReadback.trim().replace(/\s+/g, " ").toLowerCase() ===
      exactText.trim().replace(/\s+/g, " ").toLowerCase();
  const qaPass = preview?.qaStatus === "pass" && spellingMatches && !!preview.transparentPngUrl;

  async function onGenerate() {
    if (!prompt.trim() || !exactText.trim()) {
      toast.error("Describe the design and enter the exact words for the shirt.");
      return;
    }
    setPreview(null);
    setNotConfigured(null);
    try {
      const result = await generate.mutateAsync(request);
      setPreview(result);
    } catch (e) {
      // Honest state: plugin OFF / provider not configured / stub. No fake art.
      setNotConfigured(
        e instanceof Error
          ? e.message
          : "Design generation is not configured yet. Your words are saved here — try again once it's switched on.",
      );
    }
  }

  async function onSave() {
    if (!preview || !qaPass) return;
    const id = Number(productId);
    if (!Number.isInteger(id) || id <= 0) {
      toast.error("Pick the shirt product first (enter its product number).");
      return;
    }
    try {
      await saveToCart.mutateAsync({
        productId: id, quantity: 1, request, preview,
        // Preserve personalization through cart -> checkout (backend reads
        // customizationData.personalization.text).
        personalization: { text: nameOnIt.trim() || exactText.trim() },
      });
      toast.success("Design saved to your cart with your exact words and placement.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the design.");
    }
  }

  const selectClass =
    "flex min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        {/* Landing header / intro — honest about what works today. */}
        <section className="py-10 text-center sm:py-12">
          <p className="legz-eyebrow">Custom Apparel &amp; Design</p>
          <h1 className="legz-h1 legz-gradient-text mt-3">
            The <Legz /> Design Studio
          </h1>
          <p className="legz-muted mx-auto mt-4 max-w-2xl leading-relaxed">
            Plan a shirt that's unmistakably yours: describe the design, set the
            exact words, and choose the style, size, color, and placement.
            Details are confirmed detail by detail before production — every
            name spelled right, every detail checked.
          </p>
          <p className="legz-muted mx-auto mt-3 max-w-2xl text-sm leading-relaxed">
            {generationAvailable
              ? "When you generate a preview, we read the words back and check the spelling before anything can be saved to your cart."
              : "Heads up, honestly: preview generation isn't switched on yet, so this page is for planning your design today — no fake previews, and nothing is charged. The rest of the shop works as normal."}
          </p>
          <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Link href="/products" className="legz-btn legz-btn--primary legz-btn--lg">
              Shop custom apparel
            </Link>
            <Link href="/custom-shirts" className="legz-btn legz-btn--secondary legz-btn--lg">
              How custom shirts work
            </Link>
          </div>
        </section>

        {handoff.designUrl && (
          <section className="legz-card mb-6" aria-labelledby="carried-design-h">
            <h2 id="carried-design-h" className="legz-h3">Your generated design came with you</h2>
            <img src={handoff.designUrl} alt={handoff.prompt ? `Generated design: ${handoff.prompt}` : "Your generated design"}
              className="mx-auto mt-4 max-h-80 w-auto max-w-full rounded-md border object-contain bg-black/40" />
            {handoff.prompt && <p className="legz-muted mt-3 text-sm">Prompt: {handoff.prompt}</p>}
            <p className="legz-muted mt-2 text-sm">
              It is not in your cart yet. Set the exact words below and generate a
              preview here so spelling can be checked before anything is saved
              on a real product.
            </p>
          </section>
        )}

        <Card>
        <CardHeader>
          <CardTitle>Design your shirt</CardTitle>
          <CardDescription>
            Type what you want, set the exact words, style, size, color and placement
            {generationAvailable
              ? " — then generate a preview. We read the words back and check the spelling before anything can be saved to your cart."
              : ". Preview generation is not switched on yet, so plan it here and shop ready designs in the meantime."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {!generationAvailable && (
            <div role="status" className="rounded-md border border-dashed border-gold/40 bg-gold/10 p-4 text-sm">
              <p className="font-medium">
                {studioStatus.isLoading
                  ? "Checking whether generation is available…"
                  : studioStatus.isError
                    ? "We couldn't check whether generation is available."
                    : (studioStatus.data?.reason ?? "Design generation isn't switched on yet.")}
              </p>
              <p className="mt-1 text-muted-foreground">
                {studioStatus.isLoading
                  ? "One moment — the planner below works either way."
                  : studioStatus.isError
                    ? "Generation is treated as off until we can confirm otherwise. You can still plan your words, style and placement here; no preview will be generated and nothing will be charged."
                    : "You can plan your words, style and placement here, but no preview can be generated until the owner switches generation on. No fake preview will be shown, and nothing will be charged."}
              </p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="design-prompt">Describe your design</Label>
            <Input
              id="design-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. retro sunset behind bold arched lettering"
              maxLength={500}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="design-exact-text">Exact words on the shirt</Label>
            <Input
              id="design-exact-text"
              value={exactText}
              onChange={(e) => setExactText(e.target.value)}
              placeholder="e.g. LEGZ & CO."
              maxLength={120}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="design-style">Style</Label>
              <select
                id="design-style"
                className={selectClass}
                value={style}
                onChange={(e) => setStyle(e.target.value as (typeof STYLES)[number])}
              >
                {STYLES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="design-size">Size</Label>
              <select
                id="design-size"
                className={selectClass}
                value={size}
                onChange={(e) => setSize(e.target.value as (typeof SIZES)[number])}
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="design-color">Shirt color</Label>
              <select
                id="design-color"
                className={selectClass}
                value={shirtColor}
                onChange={(e) => setShirtColor(e.target.value)}
              >
                {SHIRT_COLORS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="design-placement">Placement</Label>
              <select
                id="design-placement"
                className={selectClass}
                value={placement}
                onChange={(e) => setPlacement(e.target.value as (typeof PLACEMENTS)[number])}
              >
                {PLACEMENTS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          <Button
            onClick={onGenerate}
            disabled={generate.isPending || !generationAvailable}
            className="h-auto w-full min-h-11 whitespace-normal py-3 text-center"
          >
            {generate.isPending
              ? "Generating…"
              : generationAvailable
                ? "Generate preview"
                : "Generate preview (not switched on yet)"}
          </Button>

          {notConfigured && (
            <div role="status" className="rounded-md border border-dashed p-4 text-sm">
              <p className="font-medium">Design generation isn't switched on yet.</p>
              <p className="mt-1 text-muted-foreground">{notConfigured}</p>
              <p className="mt-1 text-muted-foreground">
                No preview was generated and nothing was charged. The rest of the shop works as normal.
              </p>
            </div>
          )}

          {preview && (
            <div className="space-y-3">
              <img
                src={preview.imageUrl}
                alt={`Preview of "${exactText}" design`}
                className="mx-auto max-h-96 rounded-md border"
              />
              <p className="text-sm">
                Spelling read-back: <strong>{preview.spellingReadback || "(not run yet)"}</strong>
                {" — "}
                {qaPass
                  ? "matches your exact words. Ready to save."
                  : "does not match yet, so saving is blocked until it does."}
              </p>
              <div className="space-y-2">
                <Label htmlFor="design-name">Name to put on it (optional — defaults to your exact words)</Label>
                <Input id="design-name" value={nameOnIt} maxLength={60}
                  onChange={(e) => setNameOnIt(e.target.value)}
                  placeholder="Exactly how it should read" />
              </div>
              <div className="flex gap-3">
                <Input
                  aria-label="Product number"
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  placeholder="Product #"
                  inputMode="numeric"
                  className="max-w-32"
                />
                <Button onClick={onSave} disabled={!qaPass || saveToCart.isPending}>
                  Save design to cart
                </Button>
              </div>
            </div>
          )}
        </CardContent>
        </Card>
      </main>
      <StoreFooter />
    </div>
  );
}
