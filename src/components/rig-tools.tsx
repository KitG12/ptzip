import { useEffect, useRef, useState } from "react";
import { FolderOpen, HeartPulse, Save, Send, Trash2, Upload, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { download, type Camera } from "@/lib/cameras";
import { parseRigs, readRigs, rigCameras, rigFile, withRig, writeRigs, type Rig } from "@/lib/rig";

// Saved rigs for venues and shows, plus one preset for every controllable camera in the list.
export function RigTools({ cameras, controllable, monitoring, onLoad, onRecall }: {
  cameras: Camera[]; controllable: number; monitoring: boolean;
  onLoad: (cameras: Camera[], name: string) => void; onRecall: (preset: number) => Promise<void>;
}) {
  const [rigs, setRigs] = useState<Rig[]>([]);
  const [chosen, setChosen] = useState("");
  const [name, setName] = useState("");
  const [preset, setPreset] = useState(1);
  const [sending, setSending] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { void readRigs().then(setRigs); }, []);
  async function store(next: Rig[], done: string) {
    try { await writeRigs(next); setRigs(next); toast.success(done); }
    catch { toast.error("Could not save rigs on this computer."); }
  }
  function save() {
    try {
      const next = withRig(rigs, name || chosen, cameras);
      setChosen(next[0]?.name ?? "");
      setName("");
      void store(next, `Rig "${next[0]?.name}" saved · ${next[0]?.cameras.length} cameras`);
    } catch (e) {
      toast.error(e instanceof Error && !/^\[/.test(e.message) ? e.message : "Give the rig a name first.");
    }
  }
  const current = rigs.find((r) => r.name === chosen);
  async function importFile(list: FileList | null) {
    const picked = list?.[0];
    if (!picked) return;
    const read = picked.size > 2 * 1024 * 1024 ? [] : parseRigs(await picked.text());
    if (!read.length) { toast.error("That file holds no ptzIP rigs."); return; }
    const names = new Set(read.map((r) => r.name));
    await store([...read, ...rigs.filter((r) => !names.has(r.name))].slice(0, 50), `${read.length} rig${read.length === 1 ? "" : "s"} imported`);
    setChosen(read[0]?.name ?? "");
    if (file.current) file.current.value = "";
  }
  return (
    <section className="rig-tools" aria-label="Rigs and presets">
      <div className="rig-group">
        <strong>Saved rigs</strong>
        <select aria-label="Saved rig" value={chosen} onChange={(e) => setChosen(e.target.value)}>
          <option value="">{rigs.length ? "Choose a rig…" : "No rigs saved yet"}</option>
          {rigs.map((r) => <option key={r.name} value={r.name}>{r.name} · {r.cameras.length}</option>)}
        </select>
        <Button variant="outline" size="sm" disabled={!current} onClick={() => current && onLoad(rigCameras(current), current.name)}><FolderOpen />Load</Button>
        <Button variant="ghost" size="icon" aria-label="Delete saved rig" title="Delete saved rig" disabled={!current} onClick={() => { void store(rigs.filter((r) => r.name !== chosen), `Rig "${chosen}" deleted`); setChosen(""); }}><Trash2 /></Button>
        <input aria-label="Rig name" placeholder={chosen ? `Save over "${chosen}" or type a new name` : "Name this rig, e.g. Main Stage"} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <Button variant="outline" size="sm" disabled={!cameras.some((c) => c.source === "local")} onClick={save}><Save />Save rig</Button>
        <Button variant="ghost" size="icon" aria-label="Export rigs to a file" title="Export rigs to a file" disabled={!rigs.length} onClick={() => download(new Blob([rigFile(rigs)], { type: "application/json" }), "ptzIP-rigs.json")}><Download /></Button>
        <Button variant="ghost" size="icon" aria-label="Import rigs from a file" title="Import rigs from a file" onClick={() => file.current?.click()}><Upload /></Button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void importFile(e.target.files)} />
      </div>
      <div className="rig-group">
        <strong>All cameras to preset</strong>
        <input aria-label="Preset number" type="number" min={1} max={100} value={preset} onChange={(e) => setPreset(Number(e.target.value))} />
        <Button variant="outline" size="sm" disabled={!controllable || sending || !Number.isInteger(preset) || preset < 1 || preset > 100}
          onClick={() => { setSending(true); void onRecall(preset).finally(() => setSending(false)); }}>
          <Send />{sending ? "Sending…" : `Recall on ${controllable} camera${controllable === 1 ? "" : "s"}`}
        </Button>
        <span className={`monitor-flag ${monitoring ? "on" : ""}`}><HeartPulse />{monitoring ? "Live monitoring on" : "Live monitoring starts after a scan"}</span>
      </div>
    </section>
  );
}
