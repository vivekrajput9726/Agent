import Link from "next/link";
import { setActiveResume, uploadResume } from "@/app/actions";
import { Empty, PageHeader, Section, formatDate } from "@/components/ui";
import { repos } from "@/lib/server/data";

export default async function ResumesPage({ searchParams }: PageProps<"/resumes">) {
  const sp = await searchParams;
  const r = repos();
  const pid = r.profiles.get().id;
  const originals = r.resumes.list(pid, "original");
  const custom = r.resumes.list(pid, "customized");
  const active = originals.find((o) => o.isActive);
  return (
    <>
      <PageHeader title="Resume Management" subtitle="Your original resume is the only source of facts. Tailored versions are generated per job." />
      {typeof sp.error === "string" && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">{sp.error}</div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Section title="Upload original resume">
            <form action={uploadResume} className="space-y-3 p-4">
              <input type="file" name="resume" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required className="text-sm" />
              <p className="text-xs text-slate-500">PDF or DOCX, text-based (not scanned). After upload, Claude extracts your profile; every fact is checked against the file and you confirm it on the Profile page.</p>
              <button className="btn-primary">Upload</button>
            </form>
          </Section>
          <Section title="Originals">
            {originals.length === 0 ? <Empty>No resume uploaded.</Empty> : (
              <ul className="divide-y divide-slate-100">
                {originals.map((o) => (
                  <li key={o.id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <div>
                      <a className="font-medium text-indigo-600" href={`/api/files/resume/${o.id}`} target="_blank">{o.label}</a>
                      <div className="text-xs text-slate-500">{formatDate(o.createdAt, true)} · {o.contentJson ? "parsed" : "parsing pending"}</div>
                    </div>
                    {o.isActive ? <span className="text-xs font-medium text-emerald-700">Active</span> : (
                      <form action={setActiveResume}><input type="hidden" name="id" value={o.id} /><button className="text-xs text-indigo-600">Make active</button></form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="space-y-6 lg:col-span-2">
          {active && (
            <Section title="Preview (active original)">
              <iframe src={`/api/files/resume/${active.id}`} className="h-[36rem] w-full rounded-b-xl" title="Resume preview" />
            </Section>
          )}
          <Section title={`Tailored versions (${custom.length})`}>
            {custom.length === 0 ? <Empty>No tailored resumes yet.</Empty> : (
              <table className="w-full"><tbody className="divide-y divide-slate-100">
                {custom.map((c) => (
                  <tr key={c.id}>
                    <td className="td"><a className="font-medium text-indigo-600" href={`/api/files/resume/${c.id}`} target="_blank">v{c.id}</a></td>
                    <td className="td">{c.label}{c.applicationId && <div><Link className="text-xs text-indigo-600" href={`/jobs/${c.applicationId}`}>Job #{c.applicationId}</Link></div>}</td>
                    <td className="td text-xs text-slate-500">{c.keywords.slice(0, 8).join(", ")}</td>
                    <td className="td whitespace-nowrap text-xs text-slate-500">{formatDate(c.createdAt, true)}</td>
                    <td className="td"><a className="btn-secondary !px-2 !py-1 text-xs" href={`/api/files/resume/${c.id}`} download>Download</a></td>
                  </tr>
                ))}
              </tbody></table>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
