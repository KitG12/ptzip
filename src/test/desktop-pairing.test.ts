import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const { pairingToken } = req("../../electron/pairing.cjs");
const folders: string[] = [];

afterEach(() => {
  while (folders.length) rmSync(folders.pop()!, { recursive: true, force: true });
});

describe("RigRunner desktop pairing token", () => {
  it("keeps the same token between app restarts", () => {
    const folder = mkdtempSync(join(tmpdir(), "ptzip-pairing-"));
    folders.push(folder);
    const file = join(folder, "rigrunner-pairing-token");
    const first = pairingToken(file);
    const restarted = pairingToken(file);
    expect(first).toMatch(/^[0-9a-f]{48}$/);
    expect(restarted).toBe(first);
  });

  it("does not reuse a token between different computers or app profiles", () => {
    const firstFolder = mkdtempSync(join(tmpdir(), "ptzip-pairing-a-"));
    const secondFolder = mkdtempSync(join(tmpdir(), "ptzip-pairing-b-"));
    folders.push(firstFolder, secondFolder);
    expect(pairingToken(join(firstFolder, "token"))).not.toBe(pairingToken(join(secondFolder, "token")));
  });
});
