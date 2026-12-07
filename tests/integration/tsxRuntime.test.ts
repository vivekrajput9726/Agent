import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chromePath } from "../browser";

// The worker runs under tsx, whose compiler injects a __name helper into functions sent to the page.
// Vitest compiles differently, so this runs the real form reader under tsx in a child process.
describe.skipIf(!chromePath())("browser automation under the worker's runtime (tsx)", () => {
  it("reads form fields without page-side ReferenceErrors", () => {
    const root = path.resolve(__dirname, "../..");
    const out = execFileSync(path.join(root, "node_modules/.bin/tsx"), ["tests/integration/tsxProbe.ts"], { cwd: root, encoding: "utf8", env: { ...process.env, NODE_ENV: "test" }, timeout: 60000 });
    expect(JSON.parse(out.trim().split("\n").pop()!).fields).toBeGreaterThan(5);
  });
});
