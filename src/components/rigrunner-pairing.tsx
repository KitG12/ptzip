import { Check, Copy, RadioTower } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function RigRunnerPairing({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  if (!token) return null;

  async function copyToken() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      toast.success("RigRunner pairing token copied");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Clipboard unavailable. Select the token to copy it.");
    }
  }

  return (
    <section className="rigrunner-pairing" aria-labelledby="rigrunner-pairing-title">
      <div className="rigrunner-pairing-heading">
        <RadioTower aria-hidden="true" />
        <div>
          <h2 id="rigrunner-pairing-title">Pair with RigRunner</h2>
          <p>Camera scanning, Panasonic presets and ATEM control use this ptzIP app.</p>
        </div>
      </div>
      <div className="rigrunner-token">
        <code aria-label="RigRunner pairing token">{token}</code>
        <Button variant="outline" size="sm" onClick={() => void copyToken()}>
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy token"}
        </Button>
      </div>
      <p className="rigrunner-token-note">
        This desktop app keeps the same token between restarts. A separately run helper creates a new token each time it starts.
      </p>
    </section>
  );
}
