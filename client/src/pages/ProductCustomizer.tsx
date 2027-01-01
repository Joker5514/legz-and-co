import { useState, useRef, useEffect } from "react";
import { Link, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Download, ShoppingCart, RotateCcw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { StoreShell } from "@/components/legz/StoreShell";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";
import { SignInCta } from "@/components/legz/SignInCta";
import { useAuth } from "@/_core/hooks/useAuth";
import { loadHandoff, saveHandoff } from "@/lib/designHandoff";

interface CustomizationData {
  prompt?: string;
  shirtColor: string;
  designText: string;
  textColor: string;
  textFont: string;
  textSize: number;
  designImage?: string;
  imagePosition: "center" | "left" | "right";
  imageScale: number;
}

const DEFAULT_CUSTOMIZATION: CustomizationData = {
  shirtColor: "#111111", // Premium black
  designText: "",
  textColor: "#FFFFFF",
  textFont: "Arial",
  textSize: 48,
  imagePosition: "center",
  imageScale: 1,
};

const SHIRT_COLORS = [
  { name: "Premium Black", value: "#111111" },
  { name: "Gold", value: "#D4AF37" },
  { name: "Charcoal", value: "#2b2b2b" },
  { name: "White", value: "#FFFFFF" },
  { name: "Navy", value: "#001F3F" },
  { name: "Red", value: "#FF4136" },
  { name: "Blue", value: "#0074D9" },
  { name: "Green", value: "#2ECC40" },
];

const TEXT_FONTS = ["Arial", "Georgia", "Times New Roman", "Courier New", "Verdana", "Comic Sans MS"];

/**
 * Product Customizer Component
 * Allows customers to design custom apparel with text, colors, and images
 */
export default function ProductCustomizer() {
  const [match, params] = useRoute("/customize/:productId");
  // No arbitrary product 1 and no invented price: a cart line exists only
  // for a real product named in the URL. Without one this is an honest
  // planning/draft flow — download it or ask the shop, nothing is sold.
  const productId = match && params?.productId && /^\d+$/.test(params.productId)
    ? Number(params.productId) : null;
  const { isAuthenticated, loading: authLoading } = useAuth();
  const productQ = trpc.products.getById.useQuery(
    { id: productId ?? 0 }, { enabled: productId !== null, retry: false });
  const variantsQ = trpc.products.getVariants.useQuery(
    { productId: productId ?? 0 }, { enabled: productId !== null, retry: false });
  const product = productQ.data ?? null;
  const variants = variantsQ.data ?? [];
  const [variantId, setVariantId] = useState<number | null>(null);
  const [customization, setCustomization] = useState<CustomizationData>(() => {
    const handoff = loadHandoff(window.location.search);
    let draft: Partial<CustomizationData> = {};
    try {
      const raw = localStorage.getItem("legz-customizer-draft");
      if (raw) draft = JSON.parse(raw) as Partial<CustomizationData>;
    } catch { /* blocked storage */ }
    return {
      ...DEFAULT_CUSTOMIZATION,
      ...draft,
      ...(handoff.designUrl ? { designImage: handoff.designUrl } : {}),
      ...(handoff.prompt ? { prompt: handoff.prompt } : {}),
    };
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>(() => customization.designImage || "");
  const [isSaving, setIsSaving] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addToCartMutation = trpc.cart.addItem.useMutation();

  // Persist the draft (incl. uploaded/generated design) on this device
  // so navigating away never silently loses the customer's work.
  useEffect(() => {
    try {
      localStorage.setItem("legz-customizer-draft", JSON.stringify(customization));
      setDraftNote("Draft saved on this device.");
    } catch {
      setDraftNote("Draft could not be saved on this device (storage full) — download it to keep a copy.");
    }
  }, [customization]);

  // Draw the preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Set canvas size
    canvas.width = 400;
    canvas.height = 500;

    // Draw shirt background
    ctx.fillStyle = customization.shirtColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw shirt outline
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, canvas.width, canvas.height);

    // Draw sleeves
    ctx.fillStyle = customization.shirtColor;
    ctx.fillRect(-50, 50, 50, 100);
    ctx.fillRect(canvas.width, 50, 50, 100);

    // Draw image if provided
    if (imagePreview) {
      const img = new Image();
      img.src = imagePreview;
      img.onload = () => {
        const imageWidth = 150 * customization.imageScale;
        const imageHeight = 150 * customization.imageScale;
        let x = canvas.width / 2 - imageWidth / 2;

        if (customization.imagePosition === "left") {
          x = 50;
        } else if (customization.imagePosition === "right") {
          x = canvas.width - imageWidth - 50;
        }

        ctx.drawImage(img, x, 150, imageWidth, imageHeight);
      };
    }

    // Draw text
    ctx.fillStyle = customization.textColor;
    ctx.font = `bold ${customization.textSize}px ${customization.textFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Add text shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.fillText(customization.designText, canvas.width / 2 + 2, 350 + 2);

    // Draw main text
    ctx.fillStyle = customization.textColor;
    ctx.fillText(customization.designText, canvas.width / 2, 350);
  }, [customization, imagePreview]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be less than 5MB");
      return;
    }
    setImageFile(file);
    const reader = new FileReader();
    reader.onload = (event) => {
      const raw = String(event.target?.result || "");
      const img = new Image();
      img.onload = () => {
        // Downscale so the design can actually ride in customizationData
        // (server caps it at 20k) instead of being silently dropped.
        const scale = Math.min(1, 512 / Math.max(img.width, img.height, 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        let dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        if (dataUrl.length > 16000) dataUrl = canvas.toDataURL("image/jpeg", 0.45);
        setImagePreview(dataUrl);
        setCustomization((prev) => ({ ...prev, designImage: dataUrl }));
        toast.success(dataUrl.length <= 16000
          ? "Image added — it is saved in your draft and will ride with the cart line."
          : "Image added to your draft. It is too detailed to ride in the cart, so send it to the shop with your order number.");
      };
      img.onerror = () => toast.error("That image could not be read. Try a JPG or PNG.");
      img.src = raw;
    };
    reader.readAsDataURL(file);
  };

  const handleReset = () => {
    try { localStorage.removeItem("legz-customizer-draft"); } catch { /* ignore */ }
    setCustomization(DEFAULT_CUSTOMIZATION);
    setImageFile(null);
    setImagePreview("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleAddToCart = async () => {
    if (!product || productId === null) {
      toast.error("Pick a real product first — this draft is not tied to anything sellable yet.");
      return;
    }
    if (variants.length > 0 && !variantId) {
      toast.error("Pick a size/color option first — that's what we'll make for you.");
      document.getElementById("customizer-variant")?.focus();
      return;
    }
    const payload = { ...customization, designImage: imagePreview || customization.designImage };
    if (JSON.stringify(payload).length > 19000) {
      toast.error("Your design image is too detailed to save in the cart. Download the draft and send it to the shop — nothing was added or charged.");
      return;
    }
    setIsSaving(true);
    try {
      await addToCartMutation.mutateAsync({
        productId,
        quantity: 1,
        variantId: variantId ?? undefined,
        customizationData: payload,
      });
      saveHandoff({ designUrl: payload.designImage, prompt: payload.prompt });
      toast.success("Added to cart with your custom design saved on it.");
    } catch (error: any) {
      toast.error(error?.message || "Failed to add to cart — your draft is still saved here.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadDesign = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = "custom-design.png";
    link.click();
  };

  return (
    <StoreShell>
    <main className="bg-background py-8 px-4">
      <div className="container mx-auto">
        <div className="max-w-6xl mx-auto">
          <div className="mb-8">
            <h1 className="text-4xl font-bold mb-2">Design Your Custom Apparel</h1>
            <p className="text-muted-foreground">
              Customize colors, add text, and upload images to create your unique design.
              {draftNote ? " " + draftNote : ""}
            </p>
            {customization.prompt && (
              <p className="mt-2 text-sm" role="status">Design prompt carried over: {customization.prompt}</p>
            )}
            <div className="mt-4 rounded-lg border border-dashed border-gold/40 bg-gold/10 p-4 text-sm" role="status">
              {productId === null ? (
                <>This is a <strong>planning draft</strong> — no product is selected, so there is no price and nothing can be added to a cart from here. Download your draft, <Link href="/products" className="underline inline-flex min-h-11 items-center">pick a real product</Link>, or <Link href="/support" className="underline inline-flex min-h-11 items-center">ask the shop about a custom piece</Link>.</>
              ) : productQ.isLoading ? (
                <>Loading the product this design is for…</>
              ) : product ? (
                <>Designing on <strong>{product.name}</strong> — <MoneyText cents={decimalToCents(product.basePrice)} fallback="price shown at checkout" /> before options. Final price is confirmed at checkout.</>
              ) : (
                <>That product could not be found, so this stays a planning draft — no price, no cart line. <Link href="/products" className="underline inline-flex min-h-11 items-center">Browse real products</Link>.</>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Preview */}
            <div className="flex flex-col items-center">
              <Card className="w-full">
                <CardHeader>
                  <CardTitle>Design Preview</CardTitle>
                </CardHeader>
                <CardContent className="flex justify-center bg-muted p-8">
                  <canvas
                    ref={canvasRef}
                    role="img"
                    aria-label="Preview of your custom design"
                    className="h-auto max-w-full border-2 border-border rounded-lg shadow-lg"
                  />
                </CardContent>
              </Card>

              <div className="flex gap-2 mt-4 w-full">
                <Button
                  onClick={handleDownloadDesign}
                  variant="outline"
                  className="flex-1 min-h-11"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download
                </Button>
                <Button
                  onClick={handleReset}
                  variant="outline"
                  className="flex-1 min-h-11"
                >
                  <RotateCcw className="w-4 h-4 mr-2" />
                  Reset
                </Button>
              </div>
            </div>

            {/* Customization Controls */}
            <div className="space-y-6">
              <Tabs defaultValue="shirt" className="w-full">
                <TabsList className="grid w-full grid-cols-3">
                  <TabsTrigger value="shirt" className="min-h-11">Shirt</TabsTrigger>
                  <TabsTrigger value="text" className="min-h-11">Text</TabsTrigger>
                  <TabsTrigger value="image" className="min-h-11">Image</TabsTrigger>
                </TabsList>

                {/* Shirt Tab */}
                <TabsContent value="shirt" className="space-y-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Shirt Color</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-2 gap-2">
                        {SHIRT_COLORS.map((color) => (
                          <button
                            type="button"
                            aria-pressed={customization.shirtColor === color.value}
                            key={color.value}
                            onClick={() =>
                              setCustomization((prev) => ({
                                ...prev,
                                shirtColor: color.value,
                              }))
                            }
                            className={`min-h-11 p-3 rounded-lg border-2 transition-all ${
                              customization.shirtColor === color.value
                                ? "border-primary"
                                : "border-border"
                            }`}
                            style={{ backgroundColor: color.value }}
                            title={color.name}
                          >
                            {/* Dark label on light swatches (White/Gold/Green/Red)
                                so the name stays readable — white-on-white before. */}
                            <span
                              className="text-xs font-semibold"
                              style={{ color: ["#FFFFFF", "#D4AF37", "#2ECC40", "#FF4136"].includes(color.value) ? "#111111" : "#FFFFFF" }}
                            >
                              {color.name}
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="custom-color">Custom Color</Label>
                        <div className="flex gap-2">
                          <input
                            id="custom-color"
                            type="color"
                            value={customization.shirtColor}
                            onChange={(e) =>
                              setCustomization((prev) => ({
                                ...prev,
                                shirtColor: e.target.value,
                              }))
                            }
                            className="w-16 h-11 min-h-11 rounded cursor-pointer"
                          />
                          <Input
                            type="text"
                            value={customization.shirtColor}
                            onChange={(e) =>
                              setCustomization((prev) => ({
                                ...prev,
                                shirtColor: e.target.value,
                              }))
                            }
                            placeholder="#000000"
                            aria-label="Shirt color hex code"
                            className="flex-1"
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* Text Tab */}
                <TabsContent value="text" className="space-y-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Text Design</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="design-text">Text</Label>
                        <Input
                          id="design-text"
                          value={customization.designText}
                          onChange={(e) =>
                            setCustomization((prev) => ({
                              ...prev,
                              designText: e.target.value.substring(0, 30),
                            }))
                          }
                          placeholder="Enter text"
                          maxLength={30}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="text-font">Font</Label>
                        <select
                          id="text-font"
                          value={customization.textFont}
                          onChange={(e) =>
                            setCustomization((prev) => ({
                              ...prev,
                              textFont: e.target.value,
                            }))
                          }
                          className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                        >
                          {TEXT_FONTS.map((font) => (
                            <option key={font} value={font}>
                              {font}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="text-size">
                          Size: {customization.textSize}px
                        </Label>
                        <input
                          id="text-size"
                          type="range"
                          min="24"
                          max="72"
                          value={customization.textSize}
                          onChange={(e) =>
                            setCustomization((prev) => ({
                              ...prev,
                              textSize: parseInt(e.target.value),
                            }))
                          }
                          className="w-full"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="text-color">Text Color</Label>
                        <div className="flex gap-2">
                          <input
                            id="text-color"
                            type="color"
                            value={customization.textColor}
                            onChange={(e) =>
                              setCustomization((prev) => ({
                                ...prev,
                                textColor: e.target.value,
                              }))
                            }
                            className="w-16 h-11 min-h-11 rounded cursor-pointer"
                          />
                          <Input
                            type="text"
                            value={customization.textColor}
                            onChange={(e) =>
                              setCustomization((prev) => ({
                                ...prev,
                                textColor: e.target.value,
                              }))
                            }
                            placeholder="#FFFFFF"
                            className="flex-1"
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* Image Tab */}
                <TabsContent value="image" className="space-y-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Design Image</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="image-upload">Upload Image</Label>
                        <input
                          ref={fileInputRef}
                          id="image-upload"
                          type="file"
                          accept="image/*"
                          onChange={handleImageUpload}
                          className="w-full min-h-11 border rounded-md px-3 py-2"
                        />
                        <p className="text-xs text-muted-foreground">
                          Max 5MB. Supported: JPG, PNG, GIF. Your image is saved in the draft and rides with the cart line.
                          {imageFile ? ` Selected: ${imageFile.name}` : ""}
                        </p>
                      </div>

                      {imagePreview && (
                        <>
                          <div className="space-y-2">
                            <Label htmlFor="image-position">Position</Label>
                            <select
                              id="image-position"
                              value={customization.imagePosition}
                              onChange={(e) =>
                                setCustomization((prev) => ({
                                  ...prev,
                                  imagePosition: e.target.value as "center" | "left" | "right",
                                }))
                              }
                              className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </select>
                          </div>

                          <div className="space-y-2">
                            <Label htmlFor="image-scale">
                              Scale: {(customization.imageScale * 100).toFixed(0)}%
                            </Label>
                            <input
                              id="image-scale"
                              type="range"
                              min="0.5"
                              max="2"
                              step="0.1"
                              value={customization.imageScale}
                              onChange={(e) =>
                                setCustomization((prev) => ({
                                  ...prev,
                                  imageScale: parseFloat(e.target.value),
                                }))
                              }
                              className="w-full"
                            />
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>

              {product && variants.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="customizer-variant">Size / color / material (required)</Label>
                  <select id="customizer-variant" className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                    value={variantId ?? ""} onChange={(e) => setVariantId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Pick an option…</option>
                    {variants.map((v: any) => (
                      <option key={v.id} value={v.id} disabled={typeof v.stock === "number" && v.stock <= 0}>
                        {v.name}{v.size ? ` · Size ${v.size}` : ""}{v.color ? ` · ${v.color}` : ""}{typeof v.stock === "number" && v.stock <= 0 ? " · Sold out" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!authLoading && !isAuthenticated && product ? (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border p-4">
                  <span>Sign in so your cart and design are saved.</span>
                  <SignInCta label="Sign in to add to cart" />
                </div>
              ) : product ? (
                <Button onClick={handleAddToCart} disabled={isSaving} size="lg" className="w-full min-h-11">
                  {isSaving ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" />Adding...</>)
                    : (<><ShoppingCart className="w-4 h-4 mr-2" />Add {product.name} to cart</>)}
                </Button>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button asChild size="lg" className="flex-1 min-h-11"><Link href="/products">Pick a real product</Link></Button>
                  <Button asChild size="lg" variant="outline" className="flex-1 min-h-11"><Link href="/support">Ask about a custom piece</Link></Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
    </StoreShell>
  );
}
