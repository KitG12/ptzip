import { describe, expect, it } from "vitest";
import type { Camera } from "@/lib/cameras";
import { afterCheck, parseRigs, rigCameras, rigFile, suggestAddress, withRig } from "@/lib/rig";

const camera = (over: Partial<Camera> = {}): Camera => ({
  id: "local-192.168.1.147", type: "PTZ", brand: "Panasonic", model: "AW-UE100", name: "STAGE LEFT", ip: "192.168.1.147",
  port: 80, securePort: 443, mac: "4C:36:4E:00:00:01", serial: "Not reported", firmware: "1.0", protocol: "Panasonic EasyIP",
  latency: 1, status: "Online", source: "local", cidr: 24, gateway: "192.168.1.1", dns1: "0.0.0.0", dns2: "0.0.0.0", ...over,
});
const computer = { name: "en0", target: "192.168.2.0/24", limited: false, address: "192.168.2.20", cidr: 24 };

describe("Move a camera to my network", () => {
  it("offers a free address on the computer's range, with no gateway it cannot vouch for", () => {
    expect(suggestAddress(camera(), [computer], [camera()])).toMatchObject({ ip: "192.168.2.100", cidr: 24, gateway: "0.0.0.0", port: 80 });
  });
  it("skips addresses other cameras, the computer or an earlier check already hold", () => {
    const other = camera({ id: "local-192.168.2.100", ip: "192.168.2.100" });
    expect(suggestAddress(camera(), [computer], [camera(), other])?.ip).toBe("192.168.2.101");
    expect(suggestAddress(camera(), [computer], [camera()], ["192.168.2.100", "192.168.2.101"])?.ip).toBe("192.168.2.102");
    expect(suggestAddress(camera(), [{ ...computer, address: "192.168.2.100" }], [camera()])?.ip).toBe("192.168.2.101");
  });
  it("offers nothing for a camera already on the computer's range", () => {
    expect(suggestAddress(camera({ ip: "192.168.2.50" }), [computer], [])).toBeNull();
  });
  it("never offers to readdress a cinema camera", () => {
    expect(suggestAddress(camera({ type: "Cinema" }), [computer], [])).toBeNull();
  });
  it("stays within the 256 addresses around the computer on a large network", () => {
    expect(suggestAddress(camera(), [{ ...computer, address: "10.4.7.20", cidr: 16 }], [])).toMatchObject({ ip: "10.4.7.100", cidr: 16 });
  });
});

describe("Live camera monitoring", () => {
  it("marks an answering camera online with its response time", () => {
    expect(afterCheck(camera({ status: "Offline" }), { open: true, latency: 2.4 })).toMatchObject({ status: "Online", latency: 2.4 });
  });
  it("marks a silent camera offline", () => {
    expect(afterCheck(camera(), { open: false, latency: 650 }).status).toBe("Offline");
  });
  it("keeps a camera on another range labelled that way rather than offline", () => {
    expect(afterCheck(camera({ status: "Subnet Mismatch" }), { open: false, latency: 650 }).status).toBe("Subnet Mismatch");
  });
});

describe("Saved rigs", () => {
  it("saves a named rig with its patch notes and reads it back", () => {
    const rigs = withRig([], "Main Stage", [camera({ input: "3", notes: "Jib" })], "2026-12-01T10:00:00.000Z");
    const restored = parseRigs(rigFile(rigs));
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({ name: "Main Stage", cameras: [{ ip: "192.168.1.147", input: "3", notes: "Jib" }] });
  });
  it("replaces a rig saved again under the same name", () => {
    const first = withRig([], "Main Stage", [camera()]);
    const second = withRig(first, "Main Stage", [camera(), camera({ id: "b", ip: "192.168.1.148" })]);
    expect(second).toHaveLength(1);
    expect(second[0]?.cameras).toHaveLength(2);
  });
  it("refuses to save an empty rig or demo cameras", () => {
    expect(() => withRig([], "Empty", [])).toThrow("no cameras");
    expect(() => withRig([], "Demo", [camera({ source: "demo" })])).toThrow("no cameras");
  });
  it("loads every camera as unchecked until it answers", () => {
    const [rig] = withRig([], "Main Stage", [camera()]);
    expect(rigCameras(rig!)[0]).toMatchObject({ status: "Offline", latency: 0 });
  });
  it("ignores a file that is not a ptzIP rig file", () => {
    expect(parseRigs("not json")).toEqual([]);
    expect(parseRigs(JSON.stringify({ rigs: [{ name: "x", cameras: [{ ip: "evil" }] }] }))).toEqual([]);
  });
});
