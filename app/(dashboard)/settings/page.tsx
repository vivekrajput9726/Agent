import { clearBrowserSession, openAssistBrowser, saveSettings } from "@/app/actions";
import { FLOWS } from "@/automation/platformFlows";
import { PageHeader, Section } from "@/components/ui";
import { getEnv } from "@/config/env";
import { repos } from "@/lib/server/data";
import fs from "node:fs";

const PLATFORM_NOTES: Record<string, string> = {
  greenhouse: "Public job board API. Agent can fill and (if allowed) submit hosted forms.",
  lever: "Public postings API. Agent can fill and (if allowed) submit hosted forms.",
  ashby: "Public job posting API. Agent can fill and (if allowed) submit hosted forms.",
  linkedin: "From your job-alert emails. You submit on LinkedIn; the agent prepares the resume and answers.",
  naukri: "From your job-alert emails. You submit on Naukri; the agent prepares the resume and answers.",
  indeed: "From your job-alert emails. You submit on Indeed; the agent prepares the resume and answers.",
};

export default async function SettingsPage() {
  const r = repos();
  const s = r.settings.get();
  const env = getEnv();
  const profiles = fs.existsSync(env.browserProfilesDir) ? fs.readdirSync(env.browserProfilesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
  const boards = [...s.atsBoards.greenhouse.map((b) => `greenhouse:${b}`), ...s.atsBoards.lever.map((b) => `lever:${b}`), ...s.atsBoards.ashby.map((b) => `ashby:${b}`)];
  return (
    <>
      <PageHeader title="Settings" />
      <form action={saveSettings} className="space-y-6">
        <Section title="Autonomous submission">
          <div className="space-y-3 p-4 text-sm">
            <label className="flex items-start gap-2"><input type="checkbox" name="autonomousSubmission" defaultChecked={s.applications.autonomousSubmission} />
              <span><b>Allow the agent to submit applications on its own</b> for jobs scoring at or above the auto-apply threshold, on platforms where you also enable auto-submit below. It still stops for CAPTCHAs, declarations, unknown questions and duplicates.</span></label>
            <div className="grid gap-4 md:grid-cols-4">
              <div><label className="label">Daily application limit</label><input className="input" type="number" min={0} max={200} name="dailyLimit" defaultValue={s.applications.dailyLimit} /></div>
              <div><label className="label">Auto-apply min score</label><input className="input" type="number" min={0} max={100} name="autoApplyMinScore" defaultValue={s.matching.autoApplyMinScore} /></div>
              <div><label className="label">Shortlist min score</label><input className="input" type="number" min={0} max={100} name="shortlistMinScore" defaultValue={s.matching.shortlistMinScore} /></div>
              <div><label className="label">Max experience gap (years)</label><input className="input" type="number" min={0} max={20} step="0.5" name="maxExperienceGapYears" defaultValue={s.matching.maxExperienceGapYears} /></div>
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" name="headedBrowser" defaultChecked={s.applications.headedBrowser} /> Show the browser window while the agent works</label>
          </div>
        </Section>

        <Section title="Platforms">
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">Platform</th><th className="th">Enabled</th><th className="th">Auto-submit</th><th className="th">How it works</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(Object.keys(s.platforms) as Array<keyof typeof s.platforms>).map((k) => (
                <tr key={k}>
                  <td className="td font-medium capitalize">{k}</td>
                  <td className="td"><input type="checkbox" name={`${k}.enabled`} defaultChecked={s.platforms[k].enabled} /></td>
                  <td className="td">{FLOWS[k].submitMode === "auto_allowed" ? <input type="checkbox" name={`${k}.autoSubmit`} defaultChecked={s.platforms[k].autoSubmit} /> : <span className="text-xs text-slate-400">Not permitted</span>}</td>
                  <td className="td text-xs text-slate-600">{PLATFORM_NOTES[k]}</td>
                </tr>
              ))}
            </tbody></table>
        </Section>

        <Section title="Company career boards to watch">
          <div className="space-y-2 p-4">
            <textarea name="boards" className="input h-32 font-mono text-xs" defaultValue={boards.join("\n")} placeholder={"Paste any job or careers link, one per line:\nhttps://job-boards.greenhouse.io/easyship/jobs/4574454006\nhttps://jobs.lever.co/100ms\nor greenhouse:acme"} />
            <p className="text-xs text-slate-500">Links from boards.greenhouse.io / job-boards.greenhouse.io, jobs.lever.co and jobs.ashbyhq.com are converted automatically.</p>
          </div>
        </Section>

        <Section title="Schedule (Asia/Kolkata)">
          <div className="grid gap-4 p-4 md:grid-cols-2">
            <div><label className="label">Discovery runs (cron, one per line)</label><textarea name="discoveryCrons" className="input h-24 font-mono text-xs" defaultValue={s.schedule.discoveryCrons.join("\n")} />
              <p className="mt-1 text-xs text-slate-500">Default: 09:00, 14:00, 19:00 → <code>0 9 * * *</code>, <code>0 14 * * *</code>, <code>0 19 * * *</code></p></div>
            <div><label className="label">Daily summary (cron)</label><input name="dailySummaryCron" className="input font-mono text-xs" defaultValue={s.schedule.dailySummaryCron} /></div>
          </div>
        </Section>

        <Section title="Notifications">
          <div className="grid gap-4 p-4 md:grid-cols-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="emailNotifications" defaultChecked={s.notifications.email} /> Also email the daily summary (needs SMTP settings in .env.local)</label>
            <div><label className="label">Send to</label><input name="emailTo" type="email" className="input" defaultValue={s.notifications.emailTo ?? ""} /></div>
          </div>
        </Section>
        <button className="btn-primary">Save settings</button>
      </form>

      <div className="mt-6">
        <Section title="Browser sessions">
          <div className="space-y-4 p-4 text-sm">
            <p className="text-slate-600">The agent uses its own browser profiles. You log in by hand when needed; passwords are never stored. Sessions live in <code>{env.browserProfilesDir}</code> (owner-only permissions).</p>
            <form action={openAssistBrowser} className="flex gap-2">
              <input name="url" className="input max-w-md" placeholder="https://… (optional page to open)" />
              <button className="btn-secondary">Open assist browser</button>
            </form>
            <ul className="divide-y divide-slate-100">
              {profiles.length === 0 && <li className="py-2 text-slate-500">No browser sessions yet.</li>}
              {profiles.map((p) => (
                <li key={p} className="flex items-center justify-between py-2">
                  <span className="font-mono text-xs">{p}</span>
                  <form action={clearBrowserSession}><input type="hidden" name="profile" value={p} /><button className="btn-danger !px-2 !py-1 text-xs">Clear session</button></form>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500">Worker status: Claude {env.CLAUDE_ENABLED === "true" ? "enabled" : "disabled"} · Mailbox {env.IMAP_HOST ? "configured" : "not configured"} · SMTP {env.SMTP_HOST ? "configured" : "not configured"}</p>
          </div>
        </Section>
      </div>
    </>
  );
}
