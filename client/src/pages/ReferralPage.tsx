import { useAuth } from "@/_core/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { Copy, Share2, TrendingUp, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { isReferralNotConfigured, referralViewState } from "./referralState";

export default function ReferralPage() {
  const { user, loading: authLoading } = useAuth();
  const [copied, setCopied] = useState(false);

  const { data: stats, isLoading, error: statsError } = trpc.referral.getReferralStats.useQuery(undefined, {
    enabled: !!user,
    retry: false,
  });

  const generateCodeMutation = trpc.referral.generateReferralCode.useMutation({
    onSuccess: (result) => {
      toast.success("Referral code generated!");
    },
    onError: (error) => {
      toast.error(isReferralNotConfigured(error)
        ? "Referral program is not configured yet"
        : "Failed to generate referral code");
    },
  });

  const copyToClipboard = () => {
    if (generateCodeMutation.data?.url) {
      navigator.clipboard.writeText(generateCodeMutation.data.url);
      setCopied(true);
      toast.success("Referral link copied!");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="p-8 text-center max-w-md">
          <h2 className="text-2xl font-bold mb-4">Sign In Required</h2>
          <p className="text-muted-foreground mb-6">
            Please sign in to access your referral dashboard.
          </p>
          <Button className="w-full">Sign In</Button>
        </Card>
      </div>
    );
  }

  const viewState = referralViewState({
    isLoading,
    error: statsError ?? generateCodeMutation.error,
    hasStats: !!stats,
  });
  if (viewState === "not_configured" || viewState === "error") {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="p-8 text-center max-w-md">
          <h2 className="text-2xl font-bold mb-4">Referral Program Unavailable</h2>
          <p className="text-muted-foreground">
            {viewState === "not_configured"
              ? "The referral program is not configured yet, so there is no referral code, link, or rewards to show."
              : "Referral information could not be loaded. Please try again later."}
          </p>
        </Card>
      </div>
    );
  }

  const referralUrl = generateCodeMutation.data?.url || "Generate code to get your link";
  const referralCode = generateCodeMutation.data?.code || "PRESS-XXXXXXXX";

  return (
    <div className="min-h-screen bg-gradient-to-br from-background to-card p-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold mb-2">Referral Program</h1>
          <p className="text-muted-foreground">
            Invite friends and earn rewards for every successful referral
          </p>
        </div>

        <Card className="p-6 bg-gradient-to-r from-primary/10 to-accent/10 border-primary/20">
          <h2 className="text-2xl font-bold mb-4">Your Referral Link</h2>
          <p className="text-muted-foreground mb-6">
            Share this link with friends. You'll earn $10 off for each successful referral!
          </p>

          <div className="bg-background p-4 rounded-lg mb-4">
            <p className="text-sm text-muted-foreground mb-2">Referral Code:</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={referralCode}
                readOnly
                className="flex-1 px-3 py-2 bg-card border border-border rounded-md text-sm font-mono"
              />
              <Button
                onClick={copyToClipboard}
                variant="outline"
                size="sm"
                className="gap-2"
                disabled={!generateCodeMutation.data}
              >
                <Copy className="w-4 h-4" />
                {copied ? "Copied!" : "Copy"}
              </Button>
            </div>
          </div>

          <div className="bg-background p-4 rounded-lg mb-4">
            <p className="text-sm text-muted-foreground mb-2">Full Referral URL:</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={referralUrl}
                readOnly
                className="flex-1 px-3 py-2 bg-card border border-border rounded-md text-sm"
              />
              <Button
                onClick={copyToClipboard}
                variant="outline"
                size="sm"
                className="gap-2"
                disabled={!generateCodeMutation.data}
              >
                <Copy className="w-4 h-4" />
                {copied ? "Copied!" : "Copy"}
              </Button>
              <Button variant="outline" size="sm" className="gap-2">
                <Share2 className="w-4 h-4" />
                Share
              </Button>
            </div>
          </div>

          {!generateCodeMutation.data && (
            <Button
              onClick={() => generateCodeMutation.mutate()}
              disabled={generateCodeMutation.isPending}
              className="w-full"
            >
              {generateCodeMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Generating...
                </>
              ) : (
                "Generate Referral Code"
              )}
            </Button>
          )}
        </Card>

        {isLoading ? (
          <div className="flex justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Total Referrals</p>
                    <p className="text-3xl font-bold">{stats?.totalReferrals || 0}</p>
                  </div>
                  <TrendingUp className="w-8 h-8 text-primary" />
                </div>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Successful</p>
                    <p className="text-3xl font-bold">{stats?.successfulReferrals || 0}</p>
                  </div>
                  <TrendingUp className="w-8 h-8 text-accent" />
                </div>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Total Earnings</p>
                    <p className="text-3xl font-bold">${stats?.totalEarnings || 0}</p>
                  </div>
                  <TrendingUp className="w-8 h-8 text-primary" />
                </div>
              </Card>
            </div>

            <Card className="p-6">
              <h3 className="text-lg font-semibold mb-4">Referral Tiers</h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
                  <div>
                    <p className="font-semibold">Silver Tier</p>
                    <p className="text-sm text-muted-foreground">5+ referrals</p>
                  </div>
                  <span className="text-accent font-bold">
                    {stats?.tier === "silver" ? "Current" : "Locked"}
                  </span>
                </div>
                <div
                  className={`flex items-center justify-between p-3 bg-background border border-border rounded-lg ${
                    stats?.tier !== "silver" ? "opacity-50" : ""
                  }`}
                >
                  <div>
                    <p className="font-semibold">Gold Tier</p>
                    <p className="text-sm text-muted-foreground">10+ referrals</p>
                  </div>
                  <span className="text-muted-foreground">
                    {stats?.nextTierAt ? `${stats.nextTierAt} more` : "Locked"}
                  </span>
                </div>
                <div
                  className={`flex items-center justify-between p-3 bg-background border border-border rounded-lg opacity-50`}
                >
                  <div>
                    <p className="font-semibold">Platinum Tier</p>
                    <p className="text-sm text-muted-foreground">25+ referrals</p>
                  </div>
                  <span className="text-muted-foreground">Locked</span>
                </div>
              </div>
            </Card>

            <Card className="p-6 bg-muted/50">
              <h3 className="font-semibold mb-3">Referral Rewards</h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>✓ $10 off for each successful referral</li>
                <li>✓ Silver tier: 5% bonus on all purchases</li>
                <li>✓ Gold tier: 10% bonus + free shipping</li>
                <li>✓ Platinum tier: 15% bonus + VIP support</li>
                <li>✓ Earn up to $1,000 per month</li>
              </ul>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
