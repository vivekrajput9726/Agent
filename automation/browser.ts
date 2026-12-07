import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { encrypt, decrypt, parseKey } from "@/utils/crypto";
import { childLogger } from "@/utils/logger";

const log = childLogger("browser");

/**
 * Persistent Playwright contexts, one profile directory per platform.
 *
 * Login is always done by the user, by hand, in the visible browser window. The agent never sees or
 * stores a password. Profile directories are created with 0700 permissions; `exportSession` writes an
 * AES-256-GCM encrypted copy of cookies/localStorage for backup and `clearSession` wipes a profile.
 */
export class BrowserManager {
  private contexts = new Map<string, BrowserContext>();

  constructor(
    private opts: {
      profilesDir: string;
      executablePath?: string;
      headed: () => boolean;
      encryptionKey?: string;
    },
  ) {
    fs.mkdirSync(opts.profilesDir, { recursive: true, mode: 0o700 });
  }

  profileDir(profile: string): string {
    if (!/^[a-z0-9_-]+$/i.test(profile)) throw new Error("Invalid profile name");
    return path.join(this.opts.profilesDir, profile);
  }

  async context(profile: string): Promise<BrowserContext> {
    const existing = this.contexts.get(profile);
    if (existing) return existing;
    const dir = this.profileDir(profile);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const ctx = await chromium.launchPersistentContext(dir, {
      headless: !this.opts.headed(),
      executablePath: this.opts.executablePath,
      viewport: { width: 1366, height: 900 },
      acceptDownloads: false,
      locale: "en-IN",
      timezoneId: "Asia/Kolkata",
      // A normal browser. No stealth plugins, no fingerprint spoofing, no automation-flag hiding.
    });
    // tsx/esbuild (used to run the worker) compiles named functions with a `__name(fn, "name")` helper.
    // Functions we pass to page.evaluate carry those calls into the page, where the helper doesn't exist.
    // Define it as a no-op in every page. It only labels functions; it changes nothing on the site.
    await ctx.addInitScript({ content: "globalThis.__name = globalThis.__name || ((fn) => fn);" });
    ctx.on("close", () => this.contexts.delete(profile));
    this.contexts.set(profile, ctx);
    log.info({ profile }, "browser context opened");
    return ctx;
  }

  async newPage(profile: string): Promise<Page> {
    const ctx = await this.context(profile);
    return ctx.newPage();
  }

  async exportSession(profile: string): Promise<string> {
    const key = parseKey(this.opts.encryptionKey);
    const ctx = await this.context(profile);
    const state = await ctx.storageState();
    const out = path.join(this.opts.profilesDir, `${profile}.state.enc`);
    fs.writeFileSync(out, encrypt(Buffer.from(JSON.stringify(state)), key), { mode: 0o600 });
    return out;
  }

  readExportedSession(profile: string): unknown {
    const key = parseKey(this.opts.encryptionKey);
    const file = path.join(this.opts.profilesDir, `${profile}.state.enc`);
    return JSON.parse(decrypt(fs.readFileSync(file), key).toString("utf8"));
  }

  async clearSession(profile: string): Promise<void> {
    const ctx = this.contexts.get(profile);
    if (ctx) await ctx.close();
    fs.rmSync(this.profileDir(profile), { recursive: true, force: true });
    fs.rmSync(path.join(this.opts.profilesDir, `${profile}.state.enc`), { force: true });
  }

  listProfiles(): string[] {
    if (!fs.existsSync(this.opts.profilesDir)) return [];
    return fs.readdirSync(this.opts.profilesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.contexts.values()].map((c) => c.close().catch(() => undefined)));
    this.contexts.clear();
  }
}
