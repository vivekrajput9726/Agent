import { addAnswer, removeAnswer, saveProfile } from "@/app/actions";
import { PageHeader, Section, formatDate } from "@/components/ui";
import { repos } from "@/lib/server/data";

const yn = (v: boolean | null) => (v == null ? "" : v ? "yes" : "no");

function YesNo({ name, value }: { name: string; value: boolean | null }) {
  return (
    <select name={name} defaultValue={yn(value)} className="input">
      <option value="">Not set (ask me)</option><option value="yes">Yes</option><option value="no">No</option>
    </select>
  );
}

export default async function ProfilePage() {
  const r = repos();
  const p = r.profiles.get();
  const field = (label: string, name: string, value: string | number | null | undefined, opts: { type?: string; hint?: string } = {}) => (
    <div><label className="label" htmlFor={name}>{label}</label><input id={name} className="input" name={name} type={opts.type ?? "text"} step="any" defaultValue={value ?? ""} />{opts.hint && <p className="mt-1 text-xs text-slate-500">{opts.hint}</p>}</div>
  );
  const area = (label: string, name: string, value: string[], hint?: string) => (
    <div><label className="label" htmlFor={name}>{label}</label><textarea id={name} className="input h-24 text-xs" name={name} defaultValue={value.join("\n")} />{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>
  );
  return (
    <>
      <PageHeader title="Candidate Profile" subtitle={p.confirmedByCandidateAt ? `Confirmed ${formatDate(p.confirmedByCandidateAt, true)}` : "Not confirmed yet. The agent only uses what's here; empty means \"ask me\"."} />
      <form action={saveProfile} className="space-y-6">
        <Section title="Contact (from your resume)">
          <div className="grid gap-4 p-4 md:grid-cols-3">
            {field("Full name", "fullName", p.contact.fullName)}{field("Email", "email", p.contact.email, { type: "email" })}{field("Phone", "phone", p.contact.phone)}
            {field("City", "city", p.contact.city)}{field("Country", "country", p.contact.country)}{field("LinkedIn", "linkedinUrl", p.contact.linkedinUrl)}
            {field("GitHub", "githubUrl", p.contact.githubUrl)}{field("Portfolio", "portfolioUrl", p.contact.portfolioUrl)}{field("Headline", "headline", p.headline)}
          </div>
        </Section>
        <Section title="Skills and experience">
          <div className="grid gap-4 p-4 md:grid-cols-3">
            {field("Total experience (years)", "totalExperienceYears", p.totalExperienceYears, { type: "number" })}
            {area("Technical skills", "technical", p.skills.technical, "One per line or comma-separated.")}
            {area("AI tools", "aiTools", p.skills.aiTools)}
            {area("Confirmed skills not on resume", "confirmedNotOnResume", p.skills.confirmedNotOnResume, "Only skills you really have. These may appear on tailored resumes.")}
          </div>
        </Section>
        <Section title="Job preferences">
          <div className="grid gap-4 p-4 md:grid-cols-3">
            {area("Target roles", "targetRoles", p.preferences.targetRoles)}
            {area("Search keywords", "searchKeywords", p.preferences.searchKeywords)}
            {area("Preferred locations", "preferredLocations", p.preferences.preferredLocations)}
            <div><label className="label">Work modes</label>
              {(["remote", "hybrid", "onsite"] as const).map((m) => <label key={m} className="mr-3 text-sm capitalize"><input type="checkbox" name="workModes" value={m} defaultChecked={p.preferences.workModes.includes(m)} /> {m}</label>)}
            </div>
            {field("Preferred salary min (LPA)", "expectedSalaryMinLpa", p.preferences.expectedSalaryMinLpa, { type: "number" })}
            {field("Preferred salary max (LPA)", "expectedSalaryMaxLpa", p.preferences.expectedSalaryMaxLpa, { type: "number" })}
            {area("Salary floors by location", "salaryFloors", p.preferences.salaryFloors.map((f) => `${f.label} | ${f.locationPatterns.join("; ")} | ${f.minLpa}`), "label | location words; separated; by; semicolons | minimum LPA")}
            {field("Remote jobs minimum (LPA)", "remoteSalaryFloorLpa", p.preferences.remoteSalaryFloorLpa, { type: "number" })}
            {field("Everywhere else minimum (LPA)", "defaultSalaryFloorLpa", p.preferences.defaultSalaryFloorLpa, { type: "number" })}
          </div>
        </Section>
        <Section title="Answers recruiters ask (never guessed)">
          <div className="grid gap-4 p-4 md:grid-cols-3">
            {field("Notice period (days)", "noticePeriodDays", p.sensitive.noticePeriodDays, { type: "number" })}
            {field("Current CTC (LPA)", "currentCtcLpa", p.sensitive.currentCtcLpa, { type: "number" })}
            <div><label className="label">Willing to relocate</label><YesNo name="willingToRelocate" value={p.sensitive.willingToRelocate} /></div>
            <div><label className="label">Authorised to work in India</label><YesNo name="workAuthorizationIndia" value={p.sensitive.workAuthorizationIndia} /></div>
            <div><label className="label">Needs visa sponsorship</label><YesNo name="requiresSponsorship" value={p.sensitive.requiresSponsorship} /></div>
          </div>
        </Section>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" /> I confirm this profile is accurate</label>
          <button className="btn-primary">Save profile</button>
        </div>
      </form>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Section title="Experience (from resume)">
          <ul className="divide-y divide-slate-100">
            {p.experience.map((e, i) => (
              <li key={i} className="px-4 py-3 text-sm">
                <div className="font-medium">{e.title} · {e.company}</div>
                <div className="text-xs text-slate-500">{e.startDate} – {e.endDate ?? "Present"}{e.location ? ` · ${e.location}` : ""}</div>
                <ul className="mt-1 list-disc pl-4 text-xs">{e.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
              </li>
            ))}
            {p.education.map((e, i) => <li key={`ed${i}`} className="px-4 py-3 text-sm"><div className="font-medium">{e.degree}</div><div className="text-xs text-slate-500">{e.institution} · {e.startDate}–{e.endDate}</div></li>)}
          </ul>
          <p className="px-4 pb-3 text-xs text-slate-500">To change these, update and re-upload your resume.</p>
        </Section>
        <Section title={`Approved answers (${p.answerBank.length})`}>
          <ul className="divide-y divide-slate-100">
            {p.answerBank.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-2 px-4 py-3 text-sm">
                <div><div className="font-medium">{a.topic}</div><div className="text-xs text-slate-500">Matches: {a.patterns.join(" · ")}</div><div className="mt-1 text-xs">{a.answer}</div></div>
                <form action={removeAnswer}><input type="hidden" name="id" value={a.id} /><button className="text-xs text-rose-600">Remove</button></form>
              </li>
            ))}
          </ul>
          <form action={addAnswer} className="grid gap-2 border-t border-slate-100 p-4">
            <input name="topic" className="input" placeholder="Topic, e.g. Years of React experience" required />
            <input name="patterns" className="input" placeholder="Question phrasings, comma-separated (e.g. years of react, react experience)" required />
            <textarea name="answer" className="input h-16" placeholder="Your exact answer" required />
            <button className="btn-secondary">Add answer</button>
          </form>
        </Section>
      </div>
    </>
  );
}
