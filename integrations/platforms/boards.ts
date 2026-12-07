/**
 * Turn any Greenhouse / Lever / Ashby job or careers URL into a board token for Settings, e.g.
 *   https://job-boards.greenhouse.io/easyship/jobs/4574454006 -> greenhouse:easyship
 *   https://jobs.lever.co/100ms/b55a...                       -> lever:100ms
 *   https://jobs.ashbyhq.com/kite/e7f8                        -> ashby:kite
 */
export function boardFromUrl(raw: string): { platform: "greenhouse" | "lever" | "ashby"; board: string } | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  const seg = u.pathname.split("/").filter(Boolean);
  const host = u.hostname.toLowerCase();
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const board = u.searchParams.get("for") ?? (seg[0] === "embed" ? null : seg[0]);
    return board ? { platform: "greenhouse", board: board.toLowerCase() } : null;
  }
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") return seg[0] ? { platform: "lever", board: seg[0].toLowerCase() } : null;
  if (host === "jobs.ashbyhq.com") return seg[0] ? { platform: "ashby", board: seg[0] } : null;
  return null;
}
