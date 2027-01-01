import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Loader2, Send, MessageCircle, Sparkles } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { AssistantMarkdown } from "@/components/AssistantMarkdown";
import { GoldLegzText } from "@/components/legz/BrandName";
import { StoreShell } from "@/components/legz/StoreShell";
import { decimalToCents, formatCents } from "@/components/legz/money";

interface Message {
  role: "user" | "assistant";
  content: string;
}

/**
 * AI Shopping Assistant Page
 * Provides product recommendations, styling tips, and shopping assistance
 */
export default function AIAssistant() {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: "👋 Hi! I'm your Legz and Co shopping assistant. I can help you find the perfect custom apparel, provide styling tips, and answer any questions about our products. What are you looking for today?",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [recommendationPrefs, setRecommendationPrefs] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const chatMutation = trpc.assistant.chat.useMutation();
  const { data: recommendationsData } = trpc.assistant.getRecommendations.useQuery(
    { preferences: recommendationPrefs || "", limit: 5 },
    { enabled: !!recommendationPrefs }
  );

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const userMessage = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: userMessage }]);
    setIsLoading(true);

    try {
      const response = await chatMutation.mutateAsync({
        message: userMessage,
        conversationHistory: messages,
      });

      setMessages((prev) => [...prev, { role: response.role as "user" | "assistant", content: typeof response.message === 'string' ? response.message : "" }]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "Sorry, I encountered an error. Please try again.",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGetRecommendations = (preferences: string) => {
    setMessages((prev) => [
      ...prev,
      { role: "user", content: `I'm looking for ${preferences}` },
    ]);
    setIsLoading(true);
    setRecommendationPrefs(preferences);
  };

  // Handle recommendations data when it arrives
  useEffect(() => {
    if (recommendationsData && isLoading) {
      const recommendationText = `Here are my top ${recommendationsData.count} recommendations for you:\n\n${(recommendationsData.recommendations as any[])
        .map((p: any) => `• **${p.name}** - ${decimalToCents(p.basePrice) !== null ? formatCents(decimalToCents(p.basePrice) as number) : "price at checkout"}`)
        .join("\n")}\n\nWould you like more details about any of these products?`;

      setMessages((prev) => [
        ...prev,
        { role: "assistant" as const, content: recommendationText },
      ]);
      setIsLoading(false);
    }
  }, [recommendationsData, isLoading]);

  return (
    <StoreShell>
    <main className="bg-background">
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          {/* Header */}
          <div className="mb-8">
            <div className="flex items-center gap-3 mb-2">
              <Sparkles className="w-6 h-6 text-primary" />
              <h1 className="text-4xl font-bold"><GoldLegzText text="Legz and Co Shopping Assistant" /></h1>
            </div>
            <p className="text-muted-foreground">
              Get personalized product recommendations and styling advice powered by AI
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {/* Quick Actions */}
            <div className="lg:col-span-1 space-y-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Quick Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Button
                    variant="outline"
                    className="w-full justify-start text-left h-auto min-h-11 py-2"
                    onClick={() => handleGetRecommendations("casual t-shirts")}
                    disabled={isLoading}
                  >
                    <MessageCircle className="w-4 h-4 mr-2 flex-shrink-0" />
                    <span className="text-xs">Casual T-Shirts</span>
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full justify-start text-left h-auto min-h-11 py-2"
                    onClick={() => handleGetRecommendations("hoodies and sweatshirts")}
                    disabled={isLoading}
                  >
                    <MessageCircle className="w-4 h-4 mr-2 flex-shrink-0" />
                    <span className="text-xs">Hoodies</span>
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full justify-start text-left h-auto min-h-11 py-2"
                    onClick={() => handleGetRecommendations("athletic wear")}
                    disabled={isLoading}
                  >
                    <MessageCircle className="w-4 h-4 mr-2 flex-shrink-0" />
                    <span className="text-xs">Athletic Wear</span>
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full justify-start text-left h-auto min-h-11 py-2"
                    onClick={() => handleGetRecommendations("vintage style apparel")}
                    disabled={isLoading}
                  >
                    <MessageCircle className="w-4 h-4 mr-2 flex-shrink-0" />
                    <span className="text-xs">Vintage Style</span>
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Tips</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground space-y-2">
                  <p>• Ask about specific styles or occasions</p>
                  <p>• Request styling tips for products</p>
                  <p>• Get customization suggestions</p>
                  <p>• Ask about shipping and returns</p>
                </CardContent>
              </Card>
            </div>

            {/* Chat Area */}
            <div className="lg:col-span-3">
              <Card className="h-full flex flex-col">
                <CardHeader>
                  <CardTitle>Chat with Assistant</CardTitle>
                  <CardDescription>
                    Ask questions about products, get recommendations, and styling advice
                  </CardDescription>
                </CardHeader>

                {/* Messages */}
                <CardContent className="flex-1 overflow-y-auto space-y-4 mb-4 max-h-96">
                  {messages.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`flex ${
                        msg.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg ${
                          msg.role === "user"
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {msg.role === "assistant" ? (
                          <AssistantMarkdown>{msg.content}</AssistantMarkdown>
                        ) : (
                          <p className="text-sm">{msg.content}</p>
                        )}
                      </div>
                    </div>
                  ))}
                  {isLoading && (
                    <div className="flex justify-start">
                      <div className="bg-muted text-muted-foreground px-4 py-2 rounded-lg">
                        <Loader2 className="w-4 h-4 animate-spin" />
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </CardContent>

                {/* Input */}
                <CardContent className="border-t pt-4">
                  <form onSubmit={handleSendMessage} className="flex gap-2">
                    <Input
                      placeholder="Ask me anything about our products..."
                      aria-label="Ask the AI assistant"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      disabled={isLoading}
                      className="flex-1 min-h-11"
                    />
                    <Button
                      type="submit"
                      aria-label="Send message"
                      disabled={isLoading || !input.trim()}
                      className="min-h-11 min-w-11"
                      size="icon"
                    >
                      {isLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </main>
    </StoreShell>
  );
}
