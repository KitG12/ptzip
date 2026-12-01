import { Check, Copy, RadioTower } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { describeRefusal, type Refusal } from "@/lib/refusals";

type Props = { token: string; refusals?: Refusal[]; onRefresh?: () => void };

function clock(time: string) {
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString();
}

export function RigRunnerPairing({ token, refusals = [], onRefresh }: Props) {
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
      <div className="rigrunner-refusals" aria-label="Refused requests">
        <div className="rigrunner-refusals-heading">
          <h3>{refusals.length ? "Most recent refused request" : "No refused requests since ptzIP started"}</h3>
          {onRefresh && <Button variant="ghost" size="sm" onClick={onRefresh}>Check again</Button>}
        </div>
        {refusals.length === 0 ? (
          <p>If RigRunner says ptzIP refused it but nothing appears here, another program is answering on 127.0.0.1:3344. Quit any helper running in Terminal and reopen ptzIP.</p>
        ) : (
          <ol>
            {refusals.map((refusal, index) => (
              <li key={`${refusal.time}-${index}`}>
                <span className="rigrunner-refusal-line">
                  {clock(refusal.time)} · {refusal.method} {refusal.path}
                  {refusal.count > 1 ? ` · ${refusal.count} times` : ""}
                </span>
                <span>Website: <code>{refusal.origin || "not stated"}</code> · Sent to: <code>{refusal.host || "not stated"}</code></span>
                <span>{describeRefusal(refusal)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
