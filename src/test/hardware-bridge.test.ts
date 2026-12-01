import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { spawn, type ChildProcess } from "node:child_process";
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const h = req("../../public/downloads/ptzip-helper.cjs");

describe("RigRunner Panasonic preset recall", () => {
  it("accepts only private IPv4 camera addresses", () => {
    expect(() => h.validatePtzRequest({ ip: "8.8.8.8", preset: 1 })).toThrow("private IPv4");
    expect(() => h.validatePtzRequest({ ip: "127.0.0.1", preset: 1 })).toThrow("private IPv4");
  });

  it("accepts presets 1 and 100 and rejects values outside 1 to 100", () => {
    expect(h.validatePtzRequest({ ip: "192.168.1.50", preset: 1 }).sent).toBe("#R00");
    expect(h.validatePtzRequest({ ip: "192.168.1.50", preset: 100 }).sent).toBe("#R99");
    expect(() => h.validatePtzRequest({ ip: "192.168.1.50", preset: 0 })).toThrow("1 to 100");
    expect(() => h.validatePtzRequest({ ip: "192.168.1.50", preset: 101 })).toThrow("1 to 100");
    expect(() => h.validatePtzRequest({ ip: "192.168.1.50", preset: 1.5 })).toThrow("whole number");
  });

  it("sends the exact Panasonic AW CGI command and reports the sent preset", async () => {
    const urls: string[] = [];
    const fetcher = async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200 };
    };
    await expect(h.recallPtzPreset({ ip: "192.168.1.50", preset: 1 }, fetcher)).resolves.toEqual({ ok: true, sent: "#R00" });
    await h.recallPtzPreset({ ip: "192.168.1.50", preset: 100 }, fetcher);
    expect(urls).toEqual([
      "http://192.168.1.50/cgi-bin/aw_ptz?cmd=%23R00&res=1",
      "http://192.168.1.50/cgi-bin/aw_ptz?cmd=%23R99&res=1",
    ]);
  });

  it("uses a three-second timeout and gives a clear no-answer error", async () => {
    expect(h.PTZ_TIMEOUT_MS).toBe(3000);
    const fetcher = async () => { throw new Error("timeout"); };
    await expect(h.recallPtzPreset({ ip: "192.168.1.50", preset: 2 }, fetcher)).rejects.toThrow("did not answer within 3 seconds");
  });
});

class FakeAtem extends EventEmitter {
  static instances: FakeAtem[] = [];
  connectCalls = 0;
  program: Array<[number, number]> = [];
  preview: Array<[number, number]> = [];
  cuts: number[] = [];
  autos: number[] = [];

  constructor(_options?: unknown) {
    super();
    FakeAtem.instances.push(this);
  }
  async connect(_ip: string) { this.connectCalls++; }
  async changeProgramInput(input: number, me: number) { this.program.push([input, me]); }
  async changePreviewInput(input: number, me: number) { this.preview.push([input, me]); }
  async cut(me: number) { this.cuts.push(me); }
  async autoTransition(me: number) { this.autos.push(me); }
}

describe("RigRunner ATEM control", () => {
  it("accepts only program, preview, cut or auto", () => {
    for (const op of ["program", "preview", "cut", "auto"]) {
      expect(h.validateAtemRequest({ ip: "192.168.1.240", op, me: 0, input: 1 }).op).toBe(op);
    }
    expect(() => h.validateAtemRequest({ ip: "192.168.1.240", op: "fade", me: 0, input: 1 })).toThrow("program, preview, cut or auto");
  });

  it("accepts M/E 0 to 3 and rejects other values", () => {
    expect(h.validateAtemRequest({ ip: "192.168.1.240", op: "cut", me: 0 }).me).toBe(0);
    expect(h.validateAtemRequest({ ip: "192.168.1.240", op: "cut", me: 3 }).me).toBe(3);
    expect(() => h.validateAtemRequest({ ip: "192.168.1.240", op: "cut", me: -1 })).toThrow("0 to 3");
    expect(() => h.validateAtemRequest({ ip: "192.168.1.240", op: "cut", me: 4 })).toThrow("0 to 3");
  });

  it("accepts only private IPv4 ATEM addresses", () => {
    expect(() => h.validateAtemRequest({ ip: "8.8.8.8", op: "cut", me: 0 })).toThrow("private IPv4");
  });

  it("keeps one connection per ATEM IP and reconnects it after a drop", async () => {
    FakeAtem.instances = [];
    const manager = h.createAtemManager(FakeAtem);
    const first = manager.atemFor("192.168.1.240");
    const second = manager.atemFor("192.168.1.240");
    const atem = FakeAtem.instances[0]!;
    atem.emit("connected");
    expect(await first).toBe(atem);
    expect(await second).toBe(atem);
    expect(manager.connections.size).toBe(1);
    expect(atem.connectCalls).toBe(1);
    atem.emit("disconnected");
    expect(atem.connectCalls).toBe(2);
    const otherPending = manager.atemFor("192.168.1.241");
    const other = FakeAtem.instances[1]!;
    other.emit("connected");
    expect(await otherPending).toBe(other);
    expect(manager.connections.size).toBe(2);
  });

  it("dispatches all four operations to the selected M/E and input", async () => {
    const atem = new FakeAtem();
    const getAtem = async () => atem;
    await h.performAtem({ ip: "192.168.1.240", op: "program", me: 2, input: 3 }, getAtem);
    await h.performAtem({ ip: "192.168.1.240", op: "preview", me: 1, input: 4 }, getAtem);
    await h.performAtem({ ip: "192.168.1.240", op: "cut", me: 3 }, getAtem);
    await expect(h.performAtem({ ip: "192.168.1.240", op: "auto", me: 0 }, getAtem)).resolves.toEqual({ ok: true });
    expect(atem.program).toEqual([[3, 2]]);
    expect(atem.preview).toEqual([[4, 1]]);
    expect(atem.cuts).toEqual([3]);
    expect(atem.autos).toEqual([0]);
  });
});

describe("RigRunner Panasonic camera moves", () => {
  const ip = "192.168.1.50";
  it("maps pan and tilt speed around a centre of 50, with 0 meaning stop", () => {
    expect(h.validatePtzRequest({ ip, op: "move", pan: 0, tilt: 0 }).sent).toBe("#PTS5050");
    expect(h.validatePtzRequest({ ip, op: "move", pan: -49, tilt: 49 }).sent).toBe("#PTS0199");
    expect(() => h.validatePtzRequest({ ip, op: "move", pan: 50, tilt: 0 })).toThrow("-49 to 49");
    expect(() => h.validatePtzRequest({ ip, op: "move", pan: 0, tilt: -50 })).toThrow("-49 to 49");
  });

  it("maps zoom speed around a centre of 50, with 0 meaning stop", () => {
    expect(h.validatePtzRequest({ ip, op: "zoom", pos: 0 }).sent).toBe("#Z50");
    expect(h.validatePtzRequest({ ip, op: "zoom", pos: 49 }).sent).toBe("#Z99");
    expect(h.validatePtzRequest({ ip, op: "zoom", pos: -49 }).sent).toBe("#Z01");
    expect(() => h.validatePtzRequest({ ip, op: "zoom", pos: 50 })).toThrow("-49 to 49");
  });

  it("stores preset N counting from 1 and still recalls a bare preset", () => {
    expect(h.validatePtzRequest({ ip, op: "store", preset: 1 }).sent).toBe("#M00");
    expect(h.validatePtzRequest({ ip, op: "store", preset: 100 }).sent).toBe("#M99");
    expect(() => h.validatePtzRequest({ ip, op: "store", preset: 101 })).toThrow("1 to 100");
    expect(h.validatePtzRequest({ ip, protocol: "panasonic", preset: 3 }).sent).toBe("#R02");
  });

  it("refuses public addresses, other protocols and unknown ops", () => {
    expect(() => h.validatePtzRequest({ ip: "8.8.8.8", op: "move", pan: 1, tilt: 1 })).toThrow("private IPv4");
    expect(() => h.validatePtzRequest({ ip, protocol: "ndi", preset: 1 })).toThrow("Unsupported camera protocol");
    expect(() => h.validatePtzRequest({ ip, op: "focus" })).toThrow("recall, move, zoom or store");
  });
});

function recorder(state?: unknown) {
  const calls: Array<[string, ...unknown[]]> = [];
  const atem = new Proxy({ state } as Record<string, unknown>, {
    get: (target, name: string) => name in target || name === "then" ? target[name] : async (...args: unknown[]) => { calls.push([name, ...args]); },
  });
  return { calls, getAtem: async () => atem };
}

const deskState = {
  info: { productIdentifier: "ATEM Mini Pro" },
  video: {
    mixEffects: [{
      index: 0, programInput: 2, previewInput: 3, transitionPosition: { inTransition: false },
      fadeToBlack: { isFullyBlack: true, inTransition: false },
      transitionProperties: { nextStyle: 1, nextSelection: [1, 2] },
      upstreamKeyers: [{ onAir: true }],
    }],
    downstreamKeyers: [{ onAir: false, properties: { tie: true } }],
    auxilliaries: [5],
    superSources: [],
  },
  media: { players: [{}] },
  fairlight: { inputs: { 1: { sources: { "-65280": {} } } } },
  streaming: { status: { state: 4 } },
};

describe("RigRunner extended ATEM commands", () => {
  const ip = "192.168.1.240";

  it("sends each new command to the switcher", async () => {
    const { calls, getAtem } = recorder();
    const run = (body: object) => h.performAtem({ ip, ...body }, getAtem);
    await run({ op: "usk", me: 1, key: 2, onAir: true });
    await run({ op: "style", me: 0, style: "wipe", rate: 30 });
    await run({ op: "next", me: 0, bkgd: true, keys: [false, true] });
    await run({ op: "dsk", key: 1, onAir: false });
    await run({ op: "dskTie", key: 0, tie: true });
    await run({ op: "ftb" });
    await run({ op: "aux", bus: 2, input: 7 });
    await run({ op: "supersource", layout: "side-by-side", boxes: [1, 2] });
    await run({ op: "mediaPlayer", player: 1, still: 0 });
    await run({ op: "audio", input: 3, gain: -6, mix: "afv" });
    await run({ op: "stream", on: true });
    await expect(run({ op: "record", on: false })).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      ["setUpstreamKeyerOnAir", true, 1, 2],
      ["setTransitionStyle", { nextStyle: 2 }, 0],
      ["setWipeTransitionSettings", { rate: 30 }, 0],
      ["setTransitionStyle", { nextSelection: [1, 4] }, 0],
      ["setDownstreamKeyOnAir", false, 1],
      ["setDownstreamKeyTie", true, 0],
      ["fadeToBlack", 0],
      ["setAuxSource", 7, 2],
      ["setSuperSourceBoxSettings", { enabled: true, source: 1, x: -800, y: 0, size: 500 }, 0, 0],
      ["setSuperSourceBoxSettings", { enabled: true, source: 2, x: 800, y: 0, size: 500 }, 1, 0],
      ["setSuperSourceBoxSettings", { enabled: false }, 2, 0],
      ["setSuperSourceBoxSettings", { enabled: false }, 3, 0],
      ["setMediaPlayerSource", { sourceType: 1, stillIndex: 0 }, 1],
      ["setClassicAudioMixerInputProps", 3, { gain: -6, mixOption: 2 }],
      ["startStreaming"],
      ["stopRecording"],
    ]);
  });

  it("uses the Fairlight mixer when the switcher has one", async () => {
    const { calls, getAtem } = recorder(deskState);
    await h.performAtem({ ip, op: "audio", input: 1, gain: -6, mix: "on" }, getAtem);
    expect(calls).toEqual([["setFairlightAudioMixerSourceProps", 1, "-65280", { faderGain: -600, mixOption: 2 }]]);
  });

  it("says when the model lacks a feature instead of sending the command", async () => {
    const { calls, getAtem } = recorder(deskState);
    await expect(h.performAtem({ ip, op: "cut", me: 1 }, getAtem)).rejects.toThrow("unsupported on this model");
    await expect(h.performAtem({ ip, op: "supersource", boxes: [1] }, getAtem)).rejects.toThrow("unsupported on this model");
    await expect(h.performAtem({ ip, op: "record", on: true }, getAtem)).rejects.toThrow("unsupported on this model");
    expect(calls).toEqual([]);
  });

  it("rejects malformed commands", () => {
    expect(() => h.validateAtemRequest({ ip, op: "usk", me: 0, key: 4, onAir: true })).toThrow("0 to 3");
    expect(() => h.validateAtemRequest({ ip, op: "dsk", key: 0, onAir: "yes" })).toThrow("true or false");
    expect(() => h.validateAtemRequest({ ip, op: "style", me: 0, style: "fade" })).toThrow("mix, dip, wipe, dve or sting");
    expect(() => h.validateAtemRequest({ ip, op: "next", me: 0, bkgd: false, keys: [false] })).toThrow("background or at least one key");
    expect(() => h.validateAtemRequest({ ip, op: "audio", input: 1, mix: "loud" })).toThrow("on, off or afv");
    expect(() => h.validateAtemRequest({ ip: "8.8.8.8", op: "ftb" })).toThrow("private IPv4");
  });

  it("reports the live desk: program and preview, keys on air, fade to black, stream and record", async () => {
    const { getAtem } = recorder(deskState);
    const state = await h.atemState(ip, getAtem);
    expect(state).toMatchObject({
      ok: true, connected: true, model: "ATEM Mini Pro",
      mixEffects: [{ me: 0, program: 2, preview: 3, keysOnAir: [true], fadeToBlack: { on: true }, style: "dip", next: { bkgd: true, keys: [true] } }],
      dsk: [{ key: 0, onAir: false, tie: true }],
      aux: [5],
      stream: { supported: true, on: true, state: "streaming" },
      record: { supported: false, on: false },
    });
    await expect(h.atemState("8.8.8.8", getAtem)).rejects.toThrow("private IPv4");
  });

  it("lists every op per protocol with the helper version matching the installer version", () => {
    const pkg = req("../../package.json") as { version: string };
    const caps = h.capabilities();
    expect(caps.version).toBe(pkg.version);
    expect(caps.protocols["panasonic-aw"]).toEqual(["recall", "move", "zoom", "store"]);
    expect(caps.protocols.atem).toEqual(["program", "preview", "cut", "auto", "usk", "style", "next", "dsk", "dskTie", "ftb", "aux", "supersource", "mediaPlayer", "audio", "stream", "record"]);
  });
});

describe("Companion refusal reasons", () => {
  const allowed = new Set(h.TRUSTED_ORIGINS as string[]);
  it("lets each trusted origin through on 127.0.0.1:3344", () => {
    for (const origin of allowed) expect(h.refusalReason("127.0.0.1:3344", origin, allowed)).toBe("");
  });
  it("names why a request is refused", () => {
    expect(h.refusalReason("localhost:3344", "https://rig-runner.lovable.app", allowed)).toBe("host");
    expect(h.refusalReason("127.0.0.1:3344", undefined, allowed)).toBe("no-origin");
    expect(h.refusalReason("127.0.0.1:3344", "https://example.com", allowed)).toBe("origin");
  });
  it("keeps the five most recent refusals, newest first, without control characters", () => {
    const list: Array<{ origin: string }> = [];
    for (let i = 0; i < 7; i++) h.noteRefusal({ method: "POST", url: "/ptz", headers: { origin: `https://site${i}.example\n`, host: "127.0.0.1:3344" } }, "origin", list);
    expect(list).toHaveLength(5);
    expect(list[0]?.origin).toBe("https://site6.example?");
  });
});

describe("RigRunner companion HTTP trust", () => {
  let child: ChildProcess | undefined;

  it("contains exactly the four approved ptzIP and RigRunner origins", () => {
    expect(h.TRUSTED_ORIGINS).toEqual([
      "https://ptzip.lovable.app",
      "https://rig-runner.lovable.app",
      "https://id-preview--14c448e6-0132-468b-bc95-5fc98080201d.lovable.app",
      "https://14c448e6-0132-468b-bc95-5fc98080201d.lovableproject.com",
    ]);
  });

  beforeAll(async () => {
    child = spawn(process.execPath, ["public/downloads/ptzip-helper.cjs"], {
      cwd: process.cwd(),
      env: { ...process.env, PTZIP_TOKEN: "rigrunner-test-token" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Companion did not start")), 5000);
      child?.stdout?.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("listening on 127.0.0.1:3344")) {
          clearTimeout(timer);
          resolve();
        }
      });
      child?.once("error", reject);
      child?.once("exit", code => {
        clearTimeout(timer);
        reject(new Error(`Companion exited early: ${code}`));
      });
    });
  }, 10000);

  afterAll(() => { child?.kill(); });

  function post(origin: string, token = "rigrunner-test-token") {
    return fetch("http://127.0.0.1:3344/health", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "X-Camera-Token": token },
      body: "{}",
    });
  }

  it("trusts ptzIP and each exact RigRunner origin", async () => {
    for (const origin of h.TRUSTED_ORIGINS) {
      const response = await post(origin);
      expect(response.status).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      const body = await response.json();
      expect(body.capabilities).toEqual(expect.arrayContaining(["panasonic-network", "ptz-recall", "atem"]));
    }
  });

  it("blocks every other origin", async () => {
    expect((await post("https://example.com")).status).toBe(403);
    expect((await post("https://rig-runner.lovable.app.evil.example")).status).toBe(403);
  });

  it("reports a refused request with the origin and host it received, to trusted callers only", async () => {
    await post("https://example.com");
    await post("https://example.com");
    const body = await (await post("https://rig-runner.lovable.app")).json();
    expect(body.refusals[0]).toMatchObject({
      reason: "origin", method: "POST", path: "/health", origin: "https://example.com", host: "127.0.0.1:3344", count: 2,
    });
  });

  function get(path: string, token = "rigrunner-test-token") {
    return fetch(`http://127.0.0.1:3344${path}`, { headers: { Origin: "https://rig-runner.lovable.app", "X-Camera-Token": token } });
  }

  it("serves capabilities and desk state by GET only with the pairing token", async () => {
    expect((await (await get("/capabilities")).json()).protocols.atem).toContain("supersource");
    expect(await (await get("/capabilities", "wrong-token")).json()).toEqual({ error: "Invalid companion token." });
    expect(await (await get("/atem/state?ip=8.8.8.8")).json()).toEqual({ ok: false, error: "ATEM IP must be a private IPv4 address." });
    expect(await (await get("/scan")).json()).toEqual({ error: "POST required." });
  });

  // Opens /ws the way a browser does and returns the HTTP status line plus the first message, if any.
  function openPush(path: string, origin = "https://rig-runner.lovable.app") {
    return new Promise<{ status: string; first: string }>((resolve, reject) => {
      const socket = connect(3344, "127.0.0.1");
      let buffer = Buffer.alloc(0);
      const finish = (first = "") => { socket.destroy(); resolve({ status: buffer.subarray(0, Math.max(0, buffer.indexOf("\r\n"))).toString(), first }); };
      socket.on("connect", () => socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:3344\r\nOrigin: ${origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`));
      socket.on("data", chunk => {
        buffer = Buffer.concat([buffer, chunk]);
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;
        if (!buffer.subarray(0, 12).toString().includes("101")) return finish();
        const frame = buffer.subarray(end + 4), size = (frame[1] ?? 0) & 127;
        if (frame.length >= 2 + size && size > 0) finish(frame.subarray(2, 2 + size).toString());
      });
      socket.on("error", reject);
    });
  }

  it("opens live push only for a trusted origin with the pairing token, and never logs the token", async () => {
    const ok = await openPush("/ws?token=rigrunner-test-token");
    expect(ok.status).toContain("101");
    expect(JSON.parse(ok.first)).toMatchObject({ type: "hello", version: h.HELPER_VERSION });
    expect((await openPush("/ws?token=wrong-token")).status).toContain("401");
    expect((await openPush("/ws")).status).toContain("401");
    expect((await openPush("/ws?token=rigrunner-test-token", "https://example.com")).status).toContain("403");
    const body = await (await post("https://rig-runner.lovable.app")).json();
    expect(JSON.stringify(body.refusals)).not.toContain("wrong-token");
    expect(body.refusals.some((r: { path: string; reason: string }) => r.path === "/ws" && r.reason === "token")).toBe(true);
  });

  it("answers a bad control command with ok false and the reason", async () => {
    const response = await fetch("http://127.0.0.1:3344/ptz", {
      method: "POST",
      headers: { Origin: "https://rig-runner.lovable.app", "Content-Type": "application/json", "X-Camera-Token": "rigrunner-test-token" },
      body: JSON.stringify({ ip: "8.8.8.8", op: "move", pan: 1, tilt: 1 }),
    });
    expect(await response.json()).toEqual({ ok: false, error: "Camera IP must be a private IPv4 address." });
  });

  it("still requires the pairing token in X-Camera-Token", async () => {
    const response = await post("https://rig-runner.lovable.app", "wrong-token");
    expect(await response.json()).toEqual({ error: "Invalid companion token." });
    const body = await (await post("https://rig-runner.lovable.app")).json();
    expect(body.refusals[0]).toMatchObject({ reason: "token", origin: "https://rig-runner.lovable.app", host: "127.0.0.1:3344" });
    expect(JSON.stringify(body.refusals)).not.toContain("wrong-token");
  });
});
