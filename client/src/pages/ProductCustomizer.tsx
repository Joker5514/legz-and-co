import { useState, useRef, useEffect } from "react";
import { useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Download, ShoppingCart, RotateCcw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

interface CustomizationData {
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
  designText: "Custom Design",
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
  const productId = match && params?.productId ? parseInt(params.productId) : 1;
  const productPrice = 29.99;
  const [customization, setCustomization] = useState<CustomizationData>(() => {
    // Design chat hands off a generated picture via ?design=<url>&prompt=<text>
    const q = new URLSearchParams(window.location.search);
    const design = q.get("design") || undefined;
    const prompt = q.get("prompt");
    return {
      ...DEFAULT_CUSTOMIZATION,
      ...(design ? { designImage: design } : {}),
      ...(prompt ? { designText: prompt.slice(0, 30) } : {}),
    };
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>(() => new URLSearchParams(window.location.search).get("design") || "");
  const [isSaving, setIsSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addToCartMutation = trpc.cart.addItem.useMutation();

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

    // Create preview
    const reader = new FileReader();
    reader.onload = (event) => {
      setImagePreview(event.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleReset = () => {
    setCustomization(DEFAULT_CUSTOMIZATION);
    setImageFile(null);
    setImagePreview("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleAddToCart = async () => {
    setIsSaving(true);
    try {
      await addToCartMutation.mutateAsync({
        productId,
        quantity: 1,
        customizationData: customization,
      });
      toast.success("Added to cart with custom design!");
    } catch (error) {
      toast.error("Failed to add to cart");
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
    <main className="min-h-screen bg-background py-8">
      <div className="container mx-auto">
        <div className="max-w-6xl mx-auto">
          <div className="mb-8">
            <h1 className="text-4xl font-bold mb-2">Design Your Custom Apparel</h1>
            <p className="text-muted-foreground">
              Customize colors, add text, and upload images to create your unique design
            </p>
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
                  className="flex-1"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download
                </Button>
                <Button
                  onClick={handleReset}
                  variant="outline"
                  className="flex-1"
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
                  <TabsTrigger value="shirt">Shirt</TabsTrigger>
                  <TabsTrigger value="text">Text</TabsTrigger>
                  <TabsTrigger value="image">Image</TabsTrigger>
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
                            key={color.value}
                            onClick={() =>
                              setCustomization((prev) => ({
                                ...prev,
                                shirtColor: color.value,
                              }))
                            }
                            className={`p-3 rounded-lg border-2 transition-all ${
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
                            className="w-16 h-10 rounded cursor-pointer"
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
                          className="w-full border rounded-md px-3 py-2 bg-background"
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
                            className="w-16 h-10 rounded cursor-pointer"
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
                          className="w-full border rounded-md px-3 py-2"
                        />
                        <p className="text-xs text-muted-foreground">
                          Max 5MB. Supported: JPG, PNG, GIF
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
                              className="w-full border rounded-md px-3 py-2 bg-background"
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

              {/* Add to Cart Button */}
              <Button
                onClick={handleAddToCart}
                disabled={isSaving}
                size="lg"
                className="w-full"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Adding...
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-4 h-4 mr-2" />
                    Add to Cart
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
