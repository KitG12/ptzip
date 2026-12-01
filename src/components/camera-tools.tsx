import { useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera as CameraIcon, Copy, Octagon, Rss, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Camera } from "@/lib/cameras";

export type CompanionCall = (path: string, data?: object) => Promise<Record<string, unknown>>;
// The control language ptzIP can speak to this camera, or null when it can only look.
export function controlProtocol(camera: Camera): "panasonic" | "visca" | null {
  if (camera.type !== "PTZ") return null;
  return camera.brand === "Panasonic" ? "panasonic" : camera.brand === "Sony" ? "visca" : null;
}
const message = (error: unknown) => (error instanceof Error ? error.message : "The camera did not answer.");
const SPEED = 20;
const SETTINGS: { setting: string; label: string; values: [string, string][] }[] = [
  { setting: "whiteBalance", label: "White balance", values: [["auto", "Auto"], ["3200K", "3200K"], ["5600K", "5600K"]] },
  { setting: "iris", label: "Iris", values: [["auto", "Auto"], ["manual", "Manual"]] },
  { setting: "gain", label: "Gain", values: [["auto", "Auto"], ["0dB", "0 dB"]] },
];

// Hands-on checks for one real camera: a still picture, a move test, picture settings and its stream address.
export function CameraTools({ camera, run, tools, log }: { camera: Camera; run: CompanionCall; tools: string[]; log: (text: string, kind?: string) => void }) {
  const [picture, setPicture] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [stream, setStream] = useState<{ rtsp: boolean; url: string; usual: boolean } | null>(null);
  const moving = useRef<"move" | "zoom" | null>(null);
  const protocol = controlProtocol(camera);
  if (!tools.includes("camera-snapshot")) {
    return (
      <section className="detail-section camera-tools">
        <h3>Camera tools</h3>
        <p className="tool-note">Install the latest ptzIP desktop app to see the picture, test movement and find stream addresses.</p>
      </section>
    );
  }
  async function act(name: string, work: () => Promise<void>) {
    setBusy(name);
    setError("");
    try { await work(); } catch (e) { setError(message(e)); } finally { setBusy(""); }
  }
  const result = (reply: Record<string, unknown>) => { if (reply["ok"] === false) throw Error(typeof reply["error"] === "string" ? reply["error"] : "The camera did not accept that."); return reply; };
  const showPicture = () => act("picture", async () => {
    const reply = result(await run("/camera/snapshot", { ip: camera.ip, port: camera.port, brand: camera.brand }));
    setPicture(typeof reply["image"] === "string" ? reply["image"] : "");
  });
  const findStream = () => act("stream", async () => {
    const reply = result(await run("/camera/streams", { ip: camera.ip, brand: camera.brand }));
    setStream({ rtsp: reply["rtsp"] === true, url: typeof reply["url"] === "string" ? reply["url"] : "", usual: reply["usual"] === true });
  });
  async function send(kind: "move" | "zoom", data: object) {
    try { result(await run("/ptz", { ip: camera.ip, protocol, op: kind, ...data })); setError(""); }
    catch (e) { setError(message(e)); }
  }
  function start(kind: "move" | "zoom", data: object) {
    moving.current = kind;
    void send(kind, data);
  }
  async function stop() {
    const kind = moving.current;
    moving.current = null;
    if (kind === "zoom") await send("zoom", { pos: 0 });
    else await send("move", { pan: 0, tilt: 0 });
  }
  // Movement lasts only while the button is held; letting go, or leaving the button, always sends stop.
  const hold = (kind: "move" | "zoom", data: object) => ({
    onPointerDown: () => start(kind, data),
    onPointerUp: () => { if (moving.current) void stop(); },
    onPointerLeave: () => { if (moving.current) void stop(); },
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(kind, data); } },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") void stop(); },
    onBlur: () => { if (moving.current) void stop(); },
  });
  const change = (setting: string, value: string, label: string) => act(`${setting}-${value}`, async () => {
    result(await run("/camera/ccu", { ip: camera.ip, setting, value }));
    toast.success(`${camera.name} · ${label}`);
    log(`${camera.name}: ${label} set.`, "success");
  });
  return (
    <section className="detail-section camera-tools" aria-label="Camera tools">
      <h3>Camera tools <span className="section-tag">LIVE</span></h3>
      <div className="tool-row">
        <Button variant="outline" size="sm" disabled={busy === "picture"} onClick={() => void showPicture()}>
          <CameraIcon />{busy === "picture" ? "Fetching…" : picture ? "Refresh picture" : "Show picture"}
        </Button>
        <Button variant="outline" size="sm" disabled={busy === "stream"} onClick={() => void findStream()}>
          <Rss />{busy === "stream" ? "Checking…" : "Find stream address"}
        </Button>
      </div>
      {picture && <img className="camera-snapshot" src={picture} alt={`Still picture from ${camera.name}`} />}
      {camera.ndi && <p className="tool-note">NDI name: <code>{camera.ndi}</code></p>}
      {stream && (stream.rtsp ? (
        <p className="tool-note">
          <code>{stream.url}</code>
          <Button variant="ghost" size="icon" aria-label="Copy stream address" title="Copy stream address" onClick={() => void navigator.clipboard.writeText(stream.url).then(() => toast.success("Stream address copied"), () => toast.error("Clipboard unavailable"))}><Copy /></Button>
          <span>{stream.usual ? `The camera's stream port answers. This is the usual ${camera.brand} address; the camera's own settings may differ.` : "The camera's stream port answers. The rest of the address depends on the model; check its manual."}</span>
        </p>
      ) : <p className="tool-note">This camera's stream port (RTSP 554) did not answer. Streaming may be switched off in the camera.</p>)}
      {protocol ? (
        <>
          <div className="move-pad" role="group" aria-label="Move test">
            <span className="tool-label">Move test · hold to move</span>
            <div className="move-grid">
              <Button variant="outline" size="icon" aria-label="Tilt up" className="pad-up" {...hold("move", { pan: 0, tilt: SPEED })}><ArrowUp /></Button>
              <Button variant="outline" size="icon" aria-label="Pan left" className="pad-left" {...hold("move", { pan: -SPEED, tilt: 0 })}><ArrowLeft /></Button>
              <Button variant="outline" size="icon" aria-label="Stop camera" title="Stop" className="pad-stop" onClick={() => void stop()}><Octagon /></Button>
              <Button variant="outline" size="icon" aria-label="Pan right" className="pad-right" {...hold("move", { pan: SPEED, tilt: 0 })}><ArrowRight /></Button>
              <Button variant="outline" size="icon" aria-label="Tilt down" className="pad-down" {...hold("move", { pan: 0, tilt: -SPEED })}><ArrowDown /></Button>
            </div>
            <div className="zoom-buttons">
              <Button variant="outline" size="sm" aria-label="Zoom out" {...hold("zoom", { pos: -SPEED })}><ZoomOut />Wide</Button>
              <Button variant="outline" size="sm" aria-label="Zoom in" {...hold("zoom", { pos: SPEED })}><ZoomIn />Tele</Button>
            </div>
          </div>
          {protocol === "panasonic" && (
            <div className="picture-settings" role="group" aria-label="Picture settings">
              {SETTINGS.map((group) => (
                <div key={group.setting}>
                  <span className="tool-label">{group.label}</span>
                  {group.values.map(([value, label]) => (
                    <Button key={value} variant="outline" size="sm" disabled={!!busy} onClick={() => void change(group.setting, value, `${group.label} ${label}`)}>{label}</Button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      ) : camera.type === "PTZ" ? (
        <p className="tool-note">Movement and picture settings work with Panasonic and Sony cameras for now. Use Open in Browser for this camera.</p>
      ) : null}
      {error && <p role="alert" className="form-error">{error}</p>}
    </section>
  );
}
