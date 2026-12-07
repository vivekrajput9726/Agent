import fs from "node:fs";
import path from "node:path";
import { getEnv } from "@/config/env";
import { isAuthenticated } from "@/lib/server/auth";
import { repos } from "@/lib/server/data";

/** Serves resumes and screenshots from DATA_DIR to an authenticated user. Never takes a path from the client. */
export async function GET(_req: Request, ctx: RouteContext<"/api/files/[kind]/[id]">) {
  if (!(await isAuthenticated())) return new Response("Unauthorized", { status: 401 });
  const { kind, id } = await ctx.params;
  const n = Number(id);
  if (!Number.isInteger(n)) return new Response("Bad request", { status: 400 });
  const r = repos();
  let file: string | null = null;
  let type = "application/octet-stream";
  let name = "file";
  if (kind === "resume") {
    const v = r.resumes.get(n);
    if (v) { file = v.filePath; type = v.mimeType; name = path.basename(v.filePath); }
  } else if (kind === "screenshot") {
    const shot = r.attempts.screenshotPath(n);
    if (shot) { file = shot; type = "image/png"; name = path.basename(shot); }
  }
  const root = getEnv().dataDir + path.sep;
  if (!file || !path.resolve(/*turbopackIgnore: true*/ file).startsWith(root) || !fs.existsSync(/*turbopackIgnore: true*/ file)) return new Response("Not found", { status: 404 });
  const disposition = type === "application/pdf" || type.startsWith("image/") ? "inline" : "attachment";
  return new Response(fs.readFileSync(/*turbopackIgnore: true*/ file), { headers: { "Content-Type": type, "Content-Disposition": `${disposition}; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
