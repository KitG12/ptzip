import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { createSocket } from "node:dgram";
import { describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const h = req("../../public/downloads/ptzip-helper.cjs");
const ip = "192.168.1.50";
const text = (body: string, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => body });

describe("VISCA over IP camera control", () => {
  it("builds the standard VISCA bytes for presets, moves and zoom", () => {
    expect(h.validatePtzRequest({ ip, protocol: "visca", preset: 1 }).sent).toBe("81 01 04 3f 02 00 ff");
    expect(h.validatePtzRequest({ ip, protocol: "sony", op: "store", preset: 100 }).sent).toBe("81 01 04 3f 01 63 ff");
    expect(h.validatePtzRequest({ ip, protocol: "visca", op: "move", pan: -49, tilt: 0 }).sent).toBe("81 01 06 01 18 01 01 03 ff");
    expect(h.validatePtzRequest({ ip, protocol: "visca", op: "move", pan: 0, tilt: 0 }).sent).toBe("81 01 06 01 01 01 03 03 ff");
    expect(h.validatePtzRequest({ ip, protocol: "visca", op: "zoom", pos: 49 }).sent).toBe("81 01 04 07 27 ff");
    expect(h.validatePtzRequest({ ip, protocol: "visca", op: "zoom", pos: 0 }).sent).toBe("81 01 04 07 00 ff");
  });

  it("keeps the same address and preset limits as Panasonic control", () => {
    expect(() => h.validatePtzRequest({ ip: "8.8.8.8", protocol: "visca", preset: 1 })).toThrow("private IPv4");
    expect(() => h.validatePtzRequest({ ip, protocol: "visca", preset: 101 })).toThrow("1 to 100");
  });

  it("sends VISCA cameras their bytes instead of a Panasonic web command", async () => {
    const sent: number[][] = [];
    const fetcher = async () => { throw Error("must not use HTTP"); };
    const result = await h.recallPtzPreset({ ip, protocol: "visca", preset: 3 }, fetcher, async (_ip: string, bytes: number[]) => { sent.push(bytes); });
    expect(result).toEqual({ ok: true, sent: "81 01 04 3f 02 02 ff" });
    expect(sent).toEqual([[0x81, 1, 4, 0x3f, 2, 2, 0xff]]);
  });

  async function standIn(reply: number[]) {
    const camera = createSocket("udp4");
    const seen: Buffer[] = [];
    camera.on("message", (message, from) => {
      seen.push(message);
      if (message.readUInt16BE(0) === 0x0200) return;
      camera.send(h.viscaPacket(0x0111, message.readUInt32BE(4), reply), from.port, from.address);
    });
    await new Promise<void>(resolve => camera.bind(0, "127.0.0.1", resolve));
    return { camera, seen, port: camera.address().port };
  }

  it("resets the sequence, sends the command and accepts the camera's acknowledgement", async () => {
    const { camera, seen, port } = await standIn([0x90, 0x41, 0xff]);
    await expect(h.viscaExchange("127.0.0.1", [0x81, 1, 4, 0x3f, 2, 0, 0xff], { port })).resolves.toEqual([0x90, 0x41, 0xff]);
    expect(seen[0]?.toString("hex")).toBe("020000010000000001");
    expect(seen[1]?.toString("hex")).toBe("010000070000000181010" + "43f0200ff");
    camera.close();
  });

  it("reports a camera that refuses the command, and one that never answers", async () => {
    const { camera, port } = await standIn([0x90, 0x60, 0x02, 0xff]);
    await expect(h.viscaExchange("127.0.0.1", [0x81, 1, 4, 0x3f, 2, 0, 0xff], { port })).rejects.toThrow("command not recognised");
    camera.close();
    await expect(h.viscaExchange("127.0.0.1", [0x81], { port, timeout: 150 })).rejects.toThrow("did not answer VISCA");
  });
});

describe("Identify a camera by its tally light", () => {
  const record = (replies: Record<string, string>) => {
    const sent: string[] = [];
    const fetcher = async (url: string) => {
      const cmd = decodeURIComponent(new URL(url).searchParams.get("cmd") ?? "");
      sent.push(cmd);
      return text(replies[cmd] ?? "");
    };
    return { sent, fetcher };
  };

  it("lights the tally for three seconds and puts it out again", async () => {
    const { sent, fetcher } = record({ "#DA": "dA0", "#DA1": "dA1", "#DA0": "dA0" });
    const waits: number[] = [];
    await expect(h.identifyCamera({ ip }, fetcher, async (ms: number) => { waits.push(ms); })).resolves.toEqual({ ok: true, seconds: 3 });
    expect(sent).toEqual(["#DA", "#DA1", "#DA0"]);
    expect(waits).toEqual([3000]);
  });

  it("never touches a tally light that is already on", async () => {
    const { sent, fetcher } = record({ "#DA": "dA1" });
    await expect(h.identifyCamera({ ip }, fetcher, async () => {})).rejects.toThrow("already on");
    expect(sent).toEqual(["#DA"]);
  });

  it("does not flash a camera that will not report its tally light", async () => {
    const { sent, fetcher } = record({ "#DA": "" });
    await expect(h.identifyCamera({ ip }, fetcher, async () => {})).rejects.toThrow("did not report");
    expect(sent).toEqual(["#DA"]);
  });

  it("applies the same rule to VISCA cameras", async () => {
    const sent: number[][] = [];
    const lit = async (_ip: string, bytes: number[]) => { sent.push(bytes); return [0x90, 0x50, 2, 0xff]; };
    await expect(h.identifyCamera({ ip, protocol: "visca" }, undefined, async () => {}, lit)).rejects.toThrow("already on");
    expect(sent).toHaveLength(1);
    const off = async (_ip: string, bytes: number[]) => { sent.push(bytes); return [0x90, 0x50, 3, 0xff]; };
    await expect(h.identifyCamera({ ip, protocol: "visca" }, undefined, async () => {}, off)).resolves.toEqual({ ok: true, seconds: 3 });
    expect(sent.slice(2).map(b => b[6])).toEqual([2, 3]);
  });

  it("refuses public addresses", async () => {
    await expect(h.identifyCamera({ ip: "8.8.8.8" })).rejects.toThrow("private IPv4");
  });
});

describe("Camera picture, settings and stream address", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const picture = (bytes: Buffer, status = 200) => async () => ({ ok: status < 300, status, arrayBuffer: async () => bytes });

  it("returns a still picture only when the camera sends a real JPEG", async () => {
    const result = await h.cameraSnapshot({ ip, brand: "Panasonic" }, picture(jpeg));
    expect(result).toEqual({ ok: true, image: `data:image/jpeg;base64,${jpeg.toString("base64")}` });
    await expect(h.cameraSnapshot({ ip, brand: "Panasonic" }, picture(Buffer.from("<html>login</html>")))).rejects.toThrow("did not offer a still picture");
  });

  it("says when the camera wants its login, and refuses public addresses", async () => {
    await expect(h.cameraSnapshot({ ip, brand: "Sony" }, picture(jpeg, 401))).rejects.toThrow("asked for its login");
    await expect(h.cameraSnapshot({ ip: "1.1.1.1", brand: "Sony" }, picture(jpeg))).rejects.toThrow("private IPv4");
  });

  it("maps each picture setting to its Panasonic command and refuses anything else", () => {
    expect(h.validateCcuRequest({ ip, setting: "whiteBalance", value: "3200K" }).sent).toBe("OAW:4");
    expect(h.validateCcuRequest({ ip, setting: "whiteBalance", value: "5600K" }).sent).toBe("OAW:5");
    expect(h.validateCcuRequest({ ip, setting: "whiteBalance", value: "auto" }).sent).toBe("OAW:0");
    expect(h.validateCcuRequest({ ip, setting: "iris", value: "auto" }).sent).toBe("ORS:1");
    expect(h.validateCcuRequest({ ip, setting: "gain", value: "0dB" }).sent).toBe("OGU:08");
    expect(() => h.validateCcuRequest({ ip, setting: "shutter", value: "auto" })).toThrow("whiteBalance, iris or gain");
    expect(() => h.validateCcuRequest({ ip, setting: "iris", value: "constructor" })).toThrow("must be one of");
    expect(() => h.validateCcuRequest({ ip: "8.8.8.8", setting: "iris", value: "auto" })).toThrow("private IPv4");
  });

  it("reports a model that does not accept a setting instead of claiming success", async () => {
    await expect(h.cameraCcu({ ip, setting: "gain", value: "auto" }, async () => text("ER1:OGU"))).rejects.toThrow("does not accept that setting");
    await expect(h.cameraCcu({ ip, setting: "iris", value: "auto" }, async () => text("ORS:1"))).resolves.toEqual({ ok: true, sent: "ORS:1", reply: "ORS:1" });
  });

  it("gives a stream address only when the camera's stream port answers", async () => {
    await expect(h.cameraStreams({ ip, brand: "Panasonic" }, async () => ({ open: true }))).resolves.toEqual({ ok: true, rtsp: true, url: `rtsp://${ip}:554/mediainput/h264/stream_1`, usual: true });
    await expect(h.cameraStreams({ ip, brand: "Panasonic" }, async () => ({ open: false }))).resolves.toEqual({ ok: true, rtsp: false, url: "", usual: true });
  });
});

describe("NDI announcements", () => {
  const name = (value: string) => Buffer.concat([...value.split("|").map(label => Buffer.concat([Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)])), Buffer.from([0])]);
  const record = (owner: Buffer, type: number, data: Buffer) => { const head = Buffer.alloc(10); head.writeUInt16BE(type, 0); head.writeUInt16BE(1, 2); head.writeUInt16BE(data.length, 8); return Buffer.concat([owner, head, data]); };
  function announcement(instance: string, address: number[]) {
    const header = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 2, 0, 0, 0, 0]);
    return Buffer.concat([header, record(name("_ndi|_tcp|local"), 12, name(`${instance}|_ndi|_tcp|local`)), record(name("camera|local"), 1, Buffer.from(address))]);
  }

  it("reads the NDI name and recognises a camera maker", () => {
    expect(h.parseMdns(announcement("BIRDDOG-P200 (CAM 1)", [192, 168, 1, 60]), "192.168.1.60")).toMatchObject({ brand: "BirdDog", ndi: "BIRDDOG-P200 (CAM 1)", ip: "192.168.1.60", protocol: "NDI (mDNS)" });
  });

  it("does not call a computer's NDI output a camera", () => {
    expect(h.parseMdns(announcement("EDIT-MAC (Screen 1)", [192, 168, 1, 61]), "192.168.1.61")).toMatchObject({ brand: "", ndi: "EDIT-MAC (Screen 1)" });
  });
});

describe("Several switchers and live push", () => {
  class FakeAtem extends EventEmitter {
    state = { info: { productIdentifier: "ATEM" }, video: { mixEffects: [{ index: 0, programInput: 1, previewInput: 2, upstreamKeyers: [] }], downstreamKeyers: [], auxilliaries: [] } };
    async connect() { queueMicrotask(() => this.emit("connected")); }
  }

  it("keeps a separate live connection for each switcher address", async () => {
    const manager = h.createAtemManager(FakeAtem);
    const first = await manager.atemFor("192.168.1.240");
    const second = await manager.atemFor("192.168.1.241");
    expect(first).not.toBe(second);
    expect(await manager.atemFor("192.168.1.240")).toBe(first);
    expect(h.atemConnections(manager).switchers).toEqual([
      { ip: "192.168.1.240", connected: true, error: "" },
      { ip: "192.168.1.241", connected: true, error: "" },
    ]);
  });

  it("pushes the desk state to a watcher at once and again when it changes", async () => {
    const atem = new FakeAtem();
    const hub = h.createPushHub(async () => atem);
    const received: { type: string; ip: string; connected: boolean; state?: { mixEffects: { program: number }[] } }[] = [];
    await hub.watch({ send: (message: never) => received.push(message) }, ["192.168.1.240"]);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(received[0]).toMatchObject({ type: "atem", ip: "192.168.1.240", connected: true });
    expect(received[0]?.state?.mixEffects[0]?.program).toBe(1);
    atem.state.video.mixEffects[0]!.programInput = 5;
    atem.emit("stateChanged");
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(received[1]?.state?.mixEffects[0]?.program).toBe(5);
    atem.emit("disconnected");
    expect(received[2]).toMatchObject({ connected: false });
  });

  it("only watches private switcher addresses", async () => {
    const hub = h.createPushHub(async () => new FakeAtem());
    await expect(hub.watch({ send() {} }, ["8.8.8.8"])).rejects.toThrow("private IPv4");
  });

  it("frames messages the way browsers expect", () => {
    expect(h.wsAccept("dGhlIHNhbXBsZSBub25jZQ==")).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    const mask = [1, 2, 3, 4], payload = Buffer.from('{"watch":{"atem":[]}}');
    const masked = Buffer.concat([Buffer.from([0x81, 0x80 | payload.length, ...mask]), Buffer.from(payload.map((b, i) => b ^ mask[i & 3]!))]);
    expect(h.wsParse(masked)).toEqual({ op: 1, text: payload.toString(), size: masked.length });
    expect(h.wsParse(masked.subarray(0, 5))).toBeNull();
    expect(h.wsFrame("hi").toString("hex")).toBe("81026869");
  });
});
