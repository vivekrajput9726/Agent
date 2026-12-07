import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * All file writes go through this store, rooted at DATA_DIR. Agents never receive raw fs access,
 * and paths are resolved and checked so nothing can escape the data directory.
 */
export class FileStore {
  constructor(private root: string) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  }

  resolve(relative: string): string {
    const full = path.resolve(this.root, relative);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error("Path escapes data directory");
    return full;
  }

  write(relative: string, data: Buffer | string): { path: string; sha256: string } {
    const full = this.resolve(relative);
    fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
    fs.writeFileSync(full, data, { mode: 0o600 });
    return { path: full, sha256: crypto.createHash("sha256").update(data).digest("hex") };
  }

  read(fullOrRelative: string): Buffer {
    const full = path.isAbsolute(fullOrRelative) ? this.assertInside(fullOrRelative) : this.resolve(fullOrRelative);
    return fs.readFileSync(full);
  }

  exists(fullOrRelative: string): boolean {
    try {
      const full = path.isAbsolute(fullOrRelative) ? this.assertInside(fullOrRelative) : this.resolve(fullOrRelative);
      return fs.existsSync(full);
    } catch {
      return false;
    }
  }

  assertInside(full: string): string {
    const resolved = path.resolve(full);
    if (!resolved.startsWith(this.root + path.sep)) throw new Error("Path outside data directory");
    return resolved;
  }

  get rootDir(): string {
    return this.root;
  }
}

export function safeFileName(s: string): string {
  return s.replace(/[^a-z0-9._-]+/gi, "_").replace(/\.{2,}/g, "_").replace(/_+/g, "_").replace(/^[._]+/, "").slice(0, 80) || "file";
}
