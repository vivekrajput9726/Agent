import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { BrowserManager } from "@/automation/browser";

export function chromePath(): string | undefined {
  const candidates = [process.env.TEST_CHROME, "/usr/bin/google-chrome", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"].filter(Boolean) as string[];
  return candidates.find((c) => fs.existsSync(c));
}

export function testBrowser(): BrowserManager {
  return new BrowserManager({ profilesDir: fs.mkdtempSync(path.join(os.tmpdir(), "ja-prof-")), executablePath: chromePath(), headed: () => false });
}

/** Tiny static server for HTML fixtures. */
export async function serve(routes: Record<string, string | { status: number; body: string }>) {
  const server = http.createServer((req, res) => {
    const r = routes[req.url?.split("?")[0] ?? "/"];
    if (r === undefined) { res.writeHead(404); res.end("not found"); return; }
    const { status, body } = typeof r === "string" ? { status: 200, body: r } : r;
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}
