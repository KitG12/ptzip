import { describe, expect, it } from "vitest";
import { demoCameras, validateChange, networkSchema, mask } from "@/lib/cameras";
import { liveChangeBlocker } from "@/components/camera-inspector";
describe("Camera network rules", () => {
  const ptz = demoCameras[2];
  const cinema = demoCameras[0];
  if (!ptz || !cinema) throw new Error("Required production fixtures are missing.");
  it("never rewrites cinema network settings", () => {
    expect(() => validateChange(cinema, cinema, demoCameras)).toThrow("Only PTZ");
  });
  it("rejects an existing camera IP collision", () => {
    expect(() => validateChange(ptz, { ...ptz, ip: "192.168.1.85" }, demoCameras)).toThrow(
      "IP collision",
    );
  });
  it("validates all octets", () => {
    expect(networkSchema.safeParse({ ...ptz, ip: "192.168.1.256" }).success).toBe(false);
  });
  it("supports a valid PTZ change", () => {
    expect(validateChange(ptz, { ...ptz, ip: "192.168.1.155" }, demoCameras).ip).toBe(
      "192.168.1.155",
    );
  });
  it("maps /24 to the specified subnet mask", () => {
    expect(mask(24)).toBe("255.255.255.0");
  });
  it("rejects broadcast addresses", () => {
    expect(() => validateChange(ptz, { ...ptz, ip: "192.168.1.255" }, demoCameras)).toThrow(
      "broadcast",
    );
  });
});
describe("Real camera address changes", () => {
  const found = { ...demoCameras[2]!, source: "local" as const, protocol: "Panasonic EasyIP" };
  it("allows a Panasonic camera found by Panasonic's setup search", () => {
    expect(liveChangeBlocker(found, true)).toBe("");
  });
  it("blocks other brands", () => {
    expect(liveChangeBlocker({ ...found, brand: "Sony" }, true)).toContain("Panasonic cameras only");
  });
  it("blocks a Panasonic camera whose current settings were not read", () => {
    expect(liveChangeBlocker({ ...found, protocol: "HTTP discovery", mac: "Not reported" }, true)).toContain("cannot be read safely");
  });
});
