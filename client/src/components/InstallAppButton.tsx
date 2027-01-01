import { useState } from "react";
import { Download, Share, SquarePlus } from "lucide-react";
import { useInstallPrompt } from "@/lib/pwa";

/**
 * "Install the app" affordance for customers and the owner.
 * Renders nothing once installed / in the native shell. On iOS (no
 * beforeinstallprompt) it shows the honest manual steps instead of a
 * dead button.
 */
export function InstallAppButton({ className = "" }: { className?: string }) {
  const { canInstall, installed, promptInstall, iosManual } = useInstallPrompt();
  const [showIosSteps, setShowIosSteps] = useState(false);
  if (installed) return null;
  if (!canInstall && !iosManual) return null;

  return (
    <div className={className}>
      <button
        type="button"
        className="legz-btn legz-btn--secondary legz-btn--lg w-full"
        onClick={() => {
          if (canInstall) void promptInstall();
          else setShowIosSteps((v) => !v);
        }}
        aria-expanded={iosManual ? showIosSteps : undefined}
      >
        <Download className="h-5 w-5" aria-hidden="true" />
        Install the Legz app
      </button>
      {iosManual && showIosSteps && (
        <p className="legz-muted text-sm mt-2 flex items-start gap-2">
          <Share className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            On iPhone/iPad: tap <strong>Share</strong>, then{" "}
            <strong>
              <SquarePlus className="h-4 w-4 inline" aria-hidden="true" /> Add to Home Screen
            </strong>
            . The app opens full-screen from your home screen.
          </span>
        </p>
      )}
    </div>
  );
}

export default InstallAppButton;
