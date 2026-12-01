import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { spawn, type ChildProcess } from "node:child_process";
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

  it("still requires the pairing token in X-Camera-Token", async () => {
    const response = await post("https://rig-runner.lovable.app", "wrong-token");
    expect(await response.json()).toEqual({ error: "Invalid companion token." });
    const body = await (await post("https://rig-runner.lovable.app")).json();
    expect(body.refusals[0]).toMatchObject({ reason: "token", origin: "https://rig-runner.lovable.app", host: "127.0.0.1:3344" });
    expect(JSON.stringify(body.refusals)).not.toContain("wrong-token");
  });
});
