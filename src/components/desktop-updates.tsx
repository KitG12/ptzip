import { useEffect, useState } from "react";
import { Download, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { desktopBridge, type DesktopUpdate } from "@/lib/desktop";

const RECHECK_MS = 6 * 60 * 60 * 1000;

export function DesktopUpdates() {
  const [version, setVersion] = useState("");
  const [offline, setOffline] = useState(false);
  const [result, setResult] = useState<DesktopUpdate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [installed, setInstalled] = useState("");
  async function check(quiet = false) {
    const bridge = desktopBridge();
    if (!bridge?.checkUpdates) {
      setError("Reinstall ptzIP to enable update checks.");
      return;
    }
    setBusy(true);
    if (!quiet) setError("");
    try { setResult(await bridge.checkUpdates()); setError(""); }
    catch { if (!quiet) setError("Update check unavailable. ptzIP keeps working without internet; try again when connected."); }
    finally { setBusy(false); }
  }
  // The user starts this: ptzIP saves the installer to Downloads, checks it and opens it. Nothing installs by itself.
  async function install() {
    const bridge = desktopBridge();
    if (!bridge?.installUpdate) return;
    setError("");
    setInstalled("");
    setProgress(0);
    const stop = bridge.onUpdateProgress?.(setProgress);
    try {
      const saved = await bridge.installUpdate();
      setInstalled(saved.opened
        ? `Installer opened${saved.verified ? " and checked against the published copy" : ""}. Quit ptzIP, then finish the installation.`
        : `Saved ${saved.file} to your Downloads folder. Quit ptzIP, then open it.`);
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, "") : "Could not download the installer.");
    } finally {
      stop?.();
      setProgress(null);
    }
  }
  useEffect(() => {
    const bridge = desktopBridge();
    setVersion(bridge?.version ?? "");
    setOffline(!!bridge?.offline);
    if (!bridge?.checkUpdates) return;
    void check(true);
    const timer = setInterval(() => void check(true), RECHECK_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!version) return null;
  const canInstall = !!desktopBridge()?.installUpdate;
  return (
    <div className="desktop-updates">
      <span className="font-mono">Installed v{version}</span>
      {offline && <span className="offline-flag" title="This app carries its own screens, so it opens on networks with no internet."><WifiOff />Works without internet</span>}
      <Button variant="ghost" size="sm" onClick={() => void check()} disabled={busy || progress !== null} title="Check desktop installer updates">
        <RefreshCw className={busy ? "spin" : ""} />{busy ? "Checking…" : "Check updates"}
      </Button>
      {result && <span role="status">{result.available ? `v${result.latest} available` : "Up to date"}</span>}
      {result?.available && result.url && (canInstall ? (
        <Button variant="outline" size="sm" disabled={progress !== null} onClick={() => void install()}>
          <Download />{progress === null ? `Download and open v${result.latest}` : `Downloading… ${Math.round(progress * 100)}%`}
        </Button>
      ) : (
        <Button asChild variant="outline" size="sm"><a href={result.url} target="_blank" rel="noreferrer"><Download />Download v{result.latest}</a></Button>
      ))}
      {installed && <span role="status">{installed}</span>}
      {error && <span role="status" className="text-muted-foreground">{error}</span>}
    </div>
  );
}
