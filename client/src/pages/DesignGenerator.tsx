import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Sparkles, ShoppingCart, Download } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { StoreShell } from "@/components/legz/StoreShell";
import { handoffPath, loadHandoff, saveHandoff } from "@/lib/designHandoff";

interface GeneratedDesign {
  id: number;
  designUrl: string;
  style: string;
  prompt: string;
}

/**
 * AI Design Generator Page
 * Allows customers to generate custom t-shirt designs using AI
 */
export default function DesignGenerator() {
  const [, navigate] = useLocation();
  const [prompt, setPrompt] = useState(() => loadHandoff(window.location.search).prompt ?? "");
  const [style, setStyle] = useState("modern");
  const [colorScheme, setColorScheme] = useState("vibrant");
  const [productType, setProductType] = useState("t-shirt");
  const [occasion, setOccasion] = useState("casual");
  const [audience, setAudience] = useState("unisex");
  const [generatedDesigns, setGeneratedDesigns] = useState<GeneratedDesign[]>(() => {
    try {
      const raw = sessionStorage.getItem("legz-generated-designs");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((d: any) => d && typeof d.designUrl === "string") : [];
    } catch { return []; }
  });
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [selectedDesign, setSelectedDesign] = useState<string | null>(() => loadHandoff(window.location.search).designUrl ?? null);
  // Persist generated work so a reload / trip to the studio never drops it.
  useEffect(() => {
    try { sessionStorage.setItem("legz-generated-designs", JSON.stringify(generatedDesigns.slice(0, 12))); } catch { /* quota */ }
  }, [generatedDesigns]);
  const [isGenerating, setIsGenerating] = useState(false);

  const generateDesignMutation = trpc.designGeneration.generateDesign.useMutation();
  const generateVariationsMutation = trpc.designGeneration.generateDesignVariations.useMutation();
  const getSuggestionsMutation = trpc.designGeneration.getDesignSuggestions.useQuery(
    { productType, occasion, audience },
    // Each attempt is metered against the daily AI quota; never auto-retry.
    { enabled: false, retry: false }
  );

  const handleGenerateDesign = async () => {
    if (!prompt.trim()) {
      toast.error("Please enter a design description");
      return;
    }

    setIsGenerating(true);
    try {
      const result = await generateDesignMutation.mutateAsync({
        prompt,
        style,
        colorScheme,
      });

      const newDesign: GeneratedDesign = {
        id: generatedDesigns.length + 1,
        designUrl: result.designUrl || "",
        style: result.style || "modern",
        prompt: result.prompt || prompt,
      };

      setGeneratedDesigns((prev) => [newDesign, ...prev]);
      setSelectedDesign(result.designUrl || null);
      toast.success("Design generated successfully!");
    } catch (error) {
      toast.error("Failed to generate design. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateVariations = async () => {
    if (!prompt.trim()) {
      toast.error("Please enter a design description");
      return;
    }

    setIsGenerating(true);
    try {
      const result = await generateVariationsMutation.mutateAsync({
        prompt,
        count: 3,
        style,
      });

      const newDesigns = result.variations.map((v: any) => ({
        id: generatedDesigns.length + result.variations.indexOf(v) + 1,
        designUrl: v.designUrl || "",
        style: v.style || "modern",
        prompt: v.prompt || prompt,
      }));

      setGeneratedDesigns((prev) => [...newDesigns, ...prev]);
      if (newDesigns.length > 0) {
        setSelectedDesign(newDesigns[0].designUrl || null);
      }
      toast.success(`Generated ${newDesigns.length} design variations!`);
    } catch (error) {
      toast.error("Failed to generate variations. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGetSuggestions = async () => {
    setIsGenerating(true);
    try {
      const result = await getSuggestionsMutation.refetch();
      if (result.data?.suggestions) {
        setSuggestions(result.data.suggestions);
      }
    } catch (error) {
      toast.error("Failed to get suggestions. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUseSuggestion = (suggestion: any) => {
    setPrompt(suggestion.prompt);
    setStyle(suggestion.style);
    setColorScheme(suggestion.colorScheme);
  };

  const handleDownloadDesign = (designUrl: string) => {
    const link = document.createElement("a");
    link.href = designUrl;
    link.download = `legz-and-co-design-${Date.now()}.png`;
    link.click();
  };

  // This generator produces artwork only; it cannot put a design on a real
  // product. Never fake an add-to-cart: route to the design studio, which
  // saves to cart only after spelling QA against a real product.
  const handleAddToCart = () => {
    if (!selectedDesign) {
      toast.error("Please select a design first");
      return;
    }
    const chosen = generatedDesigns.find((d) => d.designUrl === selectedDesign);
    const handoff = { designUrl: selectedDesign, prompt: chosen?.prompt || prompt, style: chosen?.style || style };
    saveHandoff(handoff);
    toast.info("This preview isn't in your cart yet — finish it in the design studio so it's saved on a real product. Your design and prompt are carried over.");
    navigate(handoffPath("/design-studio", handoff));
  };

  return (
    <StoreShell>
    <main className="bg-background py-8 px-4">
      <div className="container mx-auto">
        <div className="max-w-6xl mx-auto">
          {/* Header */}
          <div className="mb-8">
            <div className="flex items-center gap-3 mb-2">
              <Sparkles className="w-8 h-8 text-primary" />
              <h1 className="text-4xl font-bold">AI Design Generator</h1>
            </div>
            <p className="text-muted-foreground">
              Create unique custom apparel designs powered by AI. Describe your vision and watch it come to life.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Design Preview */}
            <div className="lg:col-span-2 space-y-6">
              {selectedDesign && (
                <Card>
                  <CardHeader>
                    <CardTitle>Design Preview</CardTitle>
                  </CardHeader>
                  <CardContent className="flex justify-center bg-muted p-8">
                    <img
                      src={selectedDesign}
                      alt={prompt ? `Generated design: ${prompt}` : "Generated design"}
                      className="max-w-full h-auto rounded-lg shadow-lg max-h-96"
                    />
                  </CardContent>
                </Card>
              )}

              {/* Generated Designs Gallery */}
              {generatedDesigns.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Generated Designs</CardTitle>
                    <CardDescription>
                      {generatedDesigns.length} design{generatedDesigns.length !== 1 ? "s" : ""} created
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                      {generatedDesigns.map((design) => (
                        <button
                          key={design.id}
                          type="button"
                          aria-pressed={selectedDesign === design.designUrl}
                          aria-label={`Select design: ${design.prompt || design.id}`}
                          onClick={() => { setSelectedDesign(design.designUrl); if (design.prompt) setPrompt(design.prompt); }}
                          className={`relative rounded-lg overflow-hidden border-2 transition-all ${
                            selectedDesign === design.designUrl
                              ? "border-primary"
                              : "border-border hover:border-primary/50"
                          }`}
                        >
                          <img
                            src={design.designUrl}
                            alt={design.prompt ? `Generated design: ${design.prompt}` : `Design ${design.id}`}
                            className="w-full h-32 object-contain bg-black/40"
                          />
                          <div className="absolute inset-0 bg-black/0 hover:bg-black/20 transition-all" />
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Controls */}
            <div className="space-y-6">
              <Tabs defaultValue="generate" className="w-full">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="generate">Generate</TabsTrigger>
                  <TabsTrigger value="suggestions">Suggestions</TabsTrigger>
                </TabsList>

                {/* Generate Tab */}
                <TabsContent value="generate" className="space-y-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Design Description</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="prompt">What do you want to design?</Label>
                        <textarea
                          id="prompt"
                          value={prompt}
                          onChange={(e) => setPrompt(e.target.value)}
                          placeholder="E.g., A minimalist mountain landscape with stars..."
                          className="w-full border rounded-md px-3 py-2 min-h-24 bg-background"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="style">Style</Label>
                        <select
                          id="style"
                          value={style}
                          onChange={(e) => setStyle(e.target.value)}
                          className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                        >
                          <option value="minimalist">Minimalist</option>
                          <option value="bold">Bold & Vibrant</option>
                          <option value="vintage">Vintage</option>
                          <option value="modern">Modern</option>
                          <option value="artistic">Artistic</option>
                          <option value="geometric">Geometric</option>
                        </select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="colorScheme">Color Scheme</Label>
                        <select
                          id="colorScheme"
                          value={colorScheme}
                          onChange={(e) => setColorScheme(e.target.value)}
                          className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                        >
                          <option value="vibrant">Vibrant</option>
                          <option value="monochrome">Monochrome</option>
                          <option value="pastel">Pastel</option>
                          <option value="dark">Dark</option>
                          <option value="neon">Neon</option>
                        </select>
                      </div>

                      <div className="space-y-2">
                        <Button
                          onClick={handleGenerateDesign}
                          disabled={isGenerating || !prompt.trim()}
                          className="w-full min-h-11"
                        >
                          {isGenerating ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              Generating...
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4 mr-2" />
                              Generate Design
                            </>
                          )}
                        </Button>

                        <Button
                          onClick={handleGenerateVariations}
                          disabled={isGenerating || !prompt.trim()}
                          variant="outline"
                          className="w-full min-h-11"
                        >
                          {isGenerating ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              Generating...
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4 mr-2" />
                              Generate 3 Variations
                            </>
                          )}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* Suggestions Tab */}
                <TabsContent value="suggestions" className="space-y-4">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Get Suggestions</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="productType">Product Type</Label>
                        <select
                          id="productType"
                          value={productType}
                          onChange={(e) => setProductType(e.target.value)}
                          className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                        >
                          <option value="t-shirt">T-Shirt</option>
                          <option value="hoodie">Hoodie</option>
                          <option value="sweatshirt">Sweatshirt</option>
                          <option value="tank-top">Tank Top</option>
                        </select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="occasion">Occasion</Label>
                        <select
                          id="occasion"
                          value={occasion}
                          onChange={(e) => setOccasion(e.target.value)}
                          className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                        >
                          <option value="casual">Casual</option>
                          <option value="professional">Professional</option>
                          <option value="party">Party</option>
                          <option value="sports">Sports</option>
                          <option value="travel">Travel</option>
                        </select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="audience">Audience</Label>
                        <select
                          id="audience"
                          value={audience}
                          onChange={(e) => setAudience(e.target.value)}
                          className="w-full min-h-11 border rounded-md px-3 py-2 bg-background"
                        >
                          <option value="unisex">Unisex</option>
                          <option value="men">Men</option>
                          <option value="women">Women</option>
                          <option value="kids">Kids</option>
                        </select>
                      </div>

                      <Button
                        onClick={handleGetSuggestions}
                        disabled={isGenerating}
                        className="w-full"
                      >
                        {isGenerating ? (
                          <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            Loading...
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 mr-2" />
                            Get Suggestions
                          </>
                        )}
                      </Button>

                      {suggestions.length > 0 && (
                        <div className="space-y-2 max-h-96 overflow-y-auto">
                          {suggestions.map((suggestion, idx) => (
                            <button
                              key={idx}
                              onClick={() => handleUseSuggestion(suggestion)}
                              className="w-full text-left p-3 rounded-lg border border-border hover:border-primary hover:bg-muted transition-all"
                            >
                              <p className="font-semibold text-sm">{suggestion.name}</p>
                              <p className="text-xs text-muted-foreground line-clamp-2">
                                {suggestion.description}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>

              {/* Action Buttons */}
              {selectedDesign && (
                <div className="space-y-2">
                  <Button
                    onClick={() => handleDownloadDesign(selectedDesign)}
                    variant="outline"
                    className="w-full min-h-11"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Download
                  </Button>

                  <Button onClick={handleAddToCart} className="w-full min-h-11">
                    <ShoppingCart className="w-4 h-4 mr-2" />
                    Finish in design studio
                  </Button>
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
