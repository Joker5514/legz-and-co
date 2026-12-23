import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Gift, ShoppingCart, TrendingUp, Award, Copy, Share2, Zap, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { isMockNotConfigured, isReferralNotConfigured } from "./referralState";

export default function LoyaltyDashboard() {
  const { user } = useAuth();
  const [isCopied, setIsCopied] = useState(false);
  const { data: loyalty } = trpc.loyalty.getAccount.useQuery();
  const spinMutation = trpc.spinner.spin.useMutation();
  const { error: wheelError } = trpc.spinner.getActiveWheel.useQuery(undefined, {
    enabled: !!user?.id,
    retry: false,
  });
  const spinUnavailable = isMockNotConfigured(wheelError) || isMockNotConfigured(spinMutation.error);
  const { data: referralData, error: referralError } = trpc.referral.getReferralStats.useQuery(
    undefined,
    { enabled: !!user?.id, retry: false }
  );
  const referralUnavailable = isReferralNotConfigured(referralError) || (!!referralError && !referralData);

  const tiers = [
    { name: "Bronze", minPoints: 0, color: "#CD7F32", benefits: ["5% discount", "Free shipping over $50"] },
    { name: "Silver", minPoints: 500, color: "#C0C0C0", benefits: ["10% discount", "Free shipping over $30", "Early access"] },
    { name: "Gold", minPoints: 1500, color: "#FFD700", benefits: ["15% discount", "Free shipping", "VIP support"] },
    { name: "Platinum", minPoints: 3000, color: "#E5E4E2", benefits: ["20% discount", "Free shipping", "Personal stylist"] },
  ];

  const currentTier = tiers.find((t) => t.name === loyalty?.tier) || tiers[0];

  const handleCopyReferralCode = () => {
    const code = `LEGZ${user?.id || "2024"}`;
    navigator.clipboard.writeText(code);
    setIsCopied(true);
    toast.success("Referral code copied!");
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleSpin = async () => {
    try {
      const result = await spinMutation.mutateAsync({
        wheelId: 1,
      });
      toast.success(`You won: ${result.reward}!`);
    } catch (error) {
      toast.error(isMockNotConfigured(error)
        ? "The spin wheel is not configured yet"
        : "Failed to spin. Try again later!");
    }
  };

  return (
    <div className="min-h-screen bg-background py-8">
      <div className="container mx-auto">
        <div className="max-w-6xl mx-auto">
          {/* Header */}
          <div className="mb-8">
            <h1 className="text-4xl font-bold mb-2">Loyalty & Rewards</h1>
            <p className="text-muted-foreground">
              Earn points, unlock rewards, and enjoy exclusive benefits
            </p>
          </div>

          {/* Points Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Your Points</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-bold text-primary mb-2">
                  {loyalty?.currentPoints || 0}
                </div>
                <p className="text-sm text-muted-foreground">
                  {Math.max(0, (tiers.find((t) => t.minPoints > (loyalty?.currentPoints || 0))?.minPoints || 0) - (loyalty?.currentPoints || 0))} points to next tier
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Current Tier</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-3">
                  <div
                    className="w-12 h-12 rounded-full"
                    style={{ backgroundColor: currentTier.color }}
                  />
                  <div>
                    <div className="text-2xl font-bold">{currentTier.name}</div>
                    <p className="text-sm text-muted-foreground">Member</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Lifetime Rewards</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-bold text-primary mb-2">
                  ${((loyalty?.currentPoints || 0) * 0.01).toFixed(2)}
                </div>
                <p className="text-sm text-muted-foreground">
                  Total rewards earned
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Main Tabs */}
          <Tabs defaultValue="rewards" className="w-full">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="rewards">Rewards</TabsTrigger>
              <TabsTrigger value="referral">Referral</TabsTrigger>
              <TabsTrigger value="spinner">Spin Wheel</TabsTrigger>
              <TabsTrigger value="tiers">Tiers</TabsTrigger>
            </TabsList>

            {/* Rewards Tab */}
            <TabsContent value="rewards" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Available Rewards</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { name: "$5 Discount", points: 500, icon: "🎟️" },
                      { name: "$10 Discount", points: 1000, icon: "🎟️" },
                      { name: "Free Shipping", points: 300, icon: "🚚" },
                      { name: "Exclusive Design", points: 2000, icon: "🎨" },
                    ].map((reward, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted transition-all"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">{reward.icon}</span>
                          <div>
                            <p className="font-semibold">{reward.name}</p>
                            <p className="text-sm text-muted-foreground">{reward.points} points</p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          disabled={(loyalty?.currentPoints || 0) < reward.points}
                        >
                          Redeem
                        </Button>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Referral Tab */}
            <TabsContent value="referral" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Referral Program</CardTitle>
                  <CardDescription>
                    Share your code and earn 100 points for each friend who joins
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {referralUnavailable ? (
                    <p className="text-sm text-muted-foreground">
                      The referral program is not configured yet, so there is no referral code to share.
                    </p>
                  ) : (
                  <>
                  <div className="space-y-2">
                    <Label>Your Referral Code</Label>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={`LEGZ${user?.id || "2024"}`}
                        className="font-mono"
                      />
                      <Button
                        onClick={handleCopyReferralCode}
                        variant="outline"
                        size="icon"
                      >
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Share Your Code</Label>
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1">
                        <Share2 className="w-4 h-4 mr-2" />
                        Share on Twitter
                      </Button>
                      <Button variant="outline" className="flex-1">
                        <Share2 className="w-4 h-4 mr-2" />
                        Share on Facebook
                      </Button>
                    </div>
                  </div>
                  </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Spinner Tab */}
            <TabsContent value="spinner" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Daily Spin Wheel</CardTitle>
                  <CardDescription>
                    Spin once per day for a chance to win bonus points
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col items-center gap-6">
                  <div className="relative w-48 h-48 rounded-full border-8 border-primary bg-gradient-to-br from-primary to-primary/50 flex items-center justify-center">
                    <div className="text-center">
                      <Zap className="w-12 h-12 text-white mx-auto mb-2" />
                      <p className="text-white font-bold">SPIN</p>
                    </div>
                  </div>

                  <Button
                    onClick={handleSpin}
                    disabled={spinMutation.isPending || spinUnavailable}
                    size="lg"
                    className="text-lg"
                  >
                    {spinMutation.isPending ? (
                      <>
                        <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                        Spinning...
                      </>
                    ) : (
                      <>
                        <Zap className="w-5 h-5 mr-2" />
                        Spin Now
                      </>
                    )}
                  </Button>

                  <p className="text-sm text-muted-foreground text-center">
                    {spinUnavailable
                      ? "The spin wheel is not configured yet."
                      : "Win between 50-500 points every day!"}
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Tiers Tab */}
            <TabsContent value="tiers" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Loyalty Tiers</CardTitle>
                  <CardDescription>
                    Unlock better benefits as you climb the tiers
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    {tiers.map((tier, idx) => (
                      <div
                        key={idx}
                        className={`p-4 border rounded-lg transition-all ${
                          currentTier.name === tier.name
                            ? "border-primary bg-primary/5"
                            : ""
                        }`}
                      >
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-3">
                            <div
                              className="w-10 h-10 rounded-full"
                              style={{ backgroundColor: tier.color }}
                            />
                            <div>
                              <h3 className="font-semibold">{tier.name}</h3>
                              <p className="text-sm text-muted-foreground">
                                {tier.minPoints.toLocaleString()} points
                              </p>
                            </div>
                          </div>
                          {currentTier.name === tier.name && (
                            <span className="text-xs font-semibold text-primary">
                              CURRENT TIER
                            </span>
                          )}
                        </div>

                        <div className="space-y-2">
                          <p className="text-sm font-semibold text-muted-foreground">
                            Benefits:
                          </p>
                          <ul className="space-y-1">
                            {tier.benefits.map((benefit, bidx) => (
                              <li
                                key={bidx}
                                className="text-sm flex items-center gap-2"
                              >
                                <Gift className="w-4 h-4 text-primary" />
                                {benefit}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
