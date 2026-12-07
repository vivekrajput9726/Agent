/** Normalise free text for comparisons and dedupe keys. */
export function normalizeText(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(pvt|private|ltd|limited|inc|llc|llp|technologies|technology|solutions|software|india)\b\.?/g, " ")
    .replace(/[^a-z0-9+#.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip HTML tags and decode the common entities. Good enough for job descriptions. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

/** Remove tracking params and fragments so the same posting maps to one URL. */
export function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    const keep = new Set(["jk", "currentJobId", "gh_jid", "id"]);
    for (const key of [...u.searchParams.keys()]) {
      if (!keep.has(key)) u.searchParams.delete(key);
    }
    u.hostname = u.hostname.replace(/^www\./, "").replace(/^in\./, "");
    let s = u.toString();
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}
