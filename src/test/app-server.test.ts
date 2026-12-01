import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { startAppServer } = createRequire(import.meta.url)("../../electron/app-server.cjs") as {
  startAppServer: (root: string, port: number) => Promise<{ server: { close: () => void }; origin: string }>;
};
// Raw requests, so the path and Host header reach the server exactly as written.
function get(port: number, path: string, host = `127.0.0.1:${port}`, method = "GET") {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { Host: host } }, res => {
      let body = "";
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("Bundled app screens for use without internet", () => {
  const port = 33977;
  let server: { close: () => void } | undefined;
  beforeAll(async () => {
    const root = mkdtempSync(join(tmpdir(), "ptzip-app-"));
    mkdirSync(join(root, "app", "assets"), { recursive: true });
    writeFileSync(join(root, "app", "index.html"), "<h1>ptzIP</h1>");
    writeFileSync(join(root, "app", "assets", "main.js"), "console.log(1)");
    writeFileSync(join(root, "secret.txt"), "outside the app folder");
    server = (await startAppServer(join(root, "app"), port)).server;
  });
  afterAll(() => server?.close());

  it("serves the app page and its files from this computer", async () => {
    expect(await get(port, "/")).toEqual({ status: 200, body: "<h1>ptzIP</h1>" });
    expect((await get(port, "/assets/main.js")).body).toBe("console.log(1)");
  });
  it("never serves files outside the bundled folder", async () => {
    expect((await get(port, "/../secret.txt")).body).not.toContain("outside");
    expect((await get(port, "/%2e%2e/secret.txt")).body).not.toContain("outside");
    expect((await get(port, "/assets/missing.js")).status).toBe(404);
  });
  it("answers only requests addressed to itself, and only reads", async () => {
    expect((await get(port, "/", "evil.example")).status).toBe(403);
    expect((await get(port, "/", undefined, "POST")).status).toBe(403);
  });
  it("refuses to start when the installer has no bundled copy", async () => {
    await expect(startAppServer(mkdtempSync(join(tmpdir(), "ptzip-empty-")), port + 1)).rejects.toThrow("no bundled copy");
  });
});
