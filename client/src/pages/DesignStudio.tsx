import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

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

type Preview = {
  imageUrl: string;
  transparentPngUrl: string;
  spellingReadback: string;
  qaStatus: "pending" | "pass" | "fail";
  provider: string;
};

export default function DesignStudio() {
  const [prompt, setPrompt] = useState("");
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
    "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Design your shirt</CardTitle>
          <CardDescription>
            Type what you want, set the exact words, style, size, color and placement — then
            generate a preview. We read the words back and check the spelling before anything
            can be saved to your cart.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {!generationAvailable && (
            <div role="status" className="rounded-md border border-dashed border-gold/40 bg-gold/10 p-4 text-sm">
              <p className="font-medium">Design generation isn't switched on yet.</p>
              <p className="mt-1 text-muted-foreground">
                {studioStatus.isLoading
                  ? "Checking whether generation is available…"
                  : "You can plan your words, style and placement here, but no preview can be generated until the owner switches generation on. Nothing will be charged."}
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
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
            className="w-full min-h-11"
          >
            {generate.isPending
              ? "Generating…"
              : generationAvailable
                ? "Generate preview"
                : "Generate preview — not switched on yet"}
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
  );
}
