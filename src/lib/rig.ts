import { z } from "zod";
import { liveCameraSchema, sameSubnet, type Camera, type Network } from "./cameras";
import { outsideConnectedRanges } from "./connection-status";
import { desktopBridge } from "./desktop";
import type { ScanNetwork } from "./scan-diagnostics";

const toNumber = (ip: string) => ip.split(".").reduce((value, part) => value * 256 + Number(part), 0);
const toIp = (value: number) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join(".");

// A free address on this computer's network for a PTZ camera that sits on a different range.
// Cinema cameras never get one: their addresses are set on the camera body.
export function suggestAddress(camera: Camera, networks: ScanNetwork[], cameras: Camera[], avoid: string[] = []): Network | null {
  if (camera.type !== "PTZ" || outsideConnectedRanges(camera.ip, networks) !== true) return null;
  const taken = new Set([...cameras.filter((c) => c.id !== camera.id).map((c) => c.ip), ...avoid]);
  for (const network of networks) {
    if (!network.address || !network.cidr || network.cidr > 30) continue;
    taken.add(network.address);
    // On large networks stay inside the 256 addresses around this computer.
    const size = 2 ** (32 - Math.max(24, network.cidr));
    const base = Math.floor(toNumber(network.address) / size) * size;
    const hosts = Array.from({ length: size - 2 }, (_, i) => base + 1 + i)
      // .1 and .254 are usually routers.
      .filter((value) => size < 256 || (value % 256 !== 1 && value % 256 !== 254));
    // Prefer .100 upwards, away from the low addresses switches and routers tend to use.
    const ordered = [...hosts.filter((value) => value - base >= 100), ...hosts.filter((value) => value - base < 100)];
    const free = ordered.map(toIp).find((ip) => !taken.has(ip));
    if (!free) continue;
    return {
      name: camera.name, port: camera.port, securePort: camera.securePort, dns1: camera.dns1, dns2: camera.dns2,
      ip: free, cidr: network.cidr,
      gateway: camera.gateway !== "0.0.0.0" && sameSubnet(camera.gateway, free, network.cidr) ? camera.gateway : "0.0.0.0",
    };
  }
  return null;
}

// Live monitoring: an answering camera is online; a silent one is offline, except that a camera
// already known to be on another range keeps that label rather than being called offline.
export function afterCheck(camera: Camera, result: { open: boolean; latency: number }): Camera {
  if (result.open) return { ...camera, status: "Online", latency: result.latency };
  if (camera.status === "Subnet Mismatch") return camera;
  return { ...camera, status: "Offline" };
}

// Saved rigs: a named camera list for a venue or show, kept on this computer.
export const rigSchema = z.object({
  name: z.string().trim().min(1).max(60),
  savedAt: z.string().max(40),
  cameras: z.array(liveCameraSchema).max(512),
});
export type Rig = z.infer<typeof rigSchema>;
const MAX_RIGS = 50;

export function parseRigs(text: string): Rig[] {
  try {
    const data: unknown = JSON.parse(text);
    const list: unknown = Array.isArray(data) ? data : (data as { rigs?: unknown } | null)?.rigs;
    if (!Array.isArray(list)) return [];
    return list.flatMap((item) => { const rig = rigSchema.safeParse(item); return rig.success ? [rig.data] : []; }).slice(0, MAX_RIGS);
  } catch {
    return [];
  }
}
// Saving under an existing name replaces that rig; only real (non-demo) cameras are kept.
export function withRig(rigs: Rig[], name: string, cameras: Camera[], savedAt = new Date().toISOString()): Rig[] {
  const rig = rigSchema.parse({ name, savedAt, cameras: cameras.filter((c) => c.source === "local") });
  if (!rig.cameras.length) throw Error("There are no cameras to save yet. Scan first.");
  return [rig, ...rigs.filter((r) => r.name !== rig.name)].slice(0, MAX_RIGS);
}
// A loaded rig starts with every camera unchecked; live monitoring then marks the ones that answer.
export function rigCameras(rig: Rig): Camera[] {
  return rig.cameras.map((c) => ({ ...c, status: "Offline" as const, latency: 0 }));
}
export const rigFile = (rigs: Rig[]) => JSON.stringify({ app: "ptzIP", rigs }, null, 2);

const STORAGE_KEY = "ptzip-saved-rigs";
export async function readRigs(): Promise<Rig[]> {
  const bridge = desktopBridge();
  try {
    if (bridge?.loadRigs) return parseRigs(await bridge.loadRigs());
    return parseRigs(window.localStorage.getItem(STORAGE_KEY) ?? "");
  } catch {
    return [];
  }
}
export async function writeRigs(rigs: Rig[]): Promise<void> {
  const bridge = desktopBridge();
  if (bridge?.saveRigs) await bridge.saveRigs(rigFile(rigs));
  else window.localStorage.setItem(STORAGE_KEY, rigFile(rigs));
}
