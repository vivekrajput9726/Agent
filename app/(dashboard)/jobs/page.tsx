import Link from "next/link";
import { captureOpenJob, rejectJob, shortlistJob } from "@/app/actions";
import { Empty, PageHeader, PlatformTag, ScoreBadge, StatusBadge, formatDate, salaryLabel } from "@/components/ui";
import { repos } from "@/lib/server/data";
import { APPLICATION_STATUSES, PLATFORMS, type ApplicationStatus, type Platform } from "@/types/domain";

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const status = one("status");
  const platform = one("platform");
  const minScore = one("minScore") ? Number(one("minScore")) : undefined;
  const search = one("q");
  const page = Math.max(1, Number(one("page") ?? 1));
  const filter = {
    statuses: status ? [status as ApplicationStatus] : undefined,
    platform: platform ? (platform as Platform) : undefined,
    minScore, search, orderBy: (one("sort") === "recent" ? "discovered" : "score") as "discovered" | "score",
  };
  const r = repos();
  const jobs = r.applications.list({ ...filter, limit: 50, offset: (page - 1) * 50 });
  const total = r.applications.count(filter);

  return (
    <>
      <PageHeader
        title="Job Discovery"
        subtitle={`${total} job${total === 1 ? "" : "s"}`}
        actions={<>
          <form action={captureOpenJob}><button className="btn-secondary" title="Reads the job page open in the agent's assist browser (career sites only)">Capture open page</button></form>
          <Link href="/jobs/new" className="btn-primary">Add job</Link>
        </>}
      />
      <form className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-6">
        <div className="md:col-span-2"><label className="label">Search</label><input className="input" name="q" defaultValue={search} placeholder="Company, title, location" /></div>
        <div><label className="label">Status</label>
          <select className="input" name="status" defaultValue={status ?? ""}><option value="">All</option>{APPLICATION_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label className="label">Platform</label>
          <select className="input" name="platform" defaultValue={platform ?? ""}><option value="">All</option>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></div>
        <div><label className="label">Min match</label><input className="input" type="number" min={0} max={100} name="minScore" defaultValue={minScore} /></div>
        <div className="flex items-end gap-2">
          <select className="input" name="sort" defaultValue={one("sort") ?? "score"}><option value="score">Best match</option><option value="recent">Newest</option></select>
          <button className="btn-secondary">Filter</button>
        </div>
      </form>
      <div className="card overflow-x-auto">
        {jobs.length === 0 ? <Empty>No jobs match these filters.</Empty> : (
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50"><tr>
              <th className="th">Match</th><th className="th">Role</th><th className="th">Salary</th><th className="th">Experience</th><th className="th">Location</th><th className="th">Status</th><th className="th">Found</th><th className="th"></th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((j) => (
                <tr key={j.id} className="hover:bg-slate-50">
                  <td className="td"><ScoreBadge score={j.matchScore} band={j.matchBand} /></td>
                  <td className="td max-w-xs">
                    <Link href={`/jobs/${j.id}`} className="font-medium hover:underline">{j.jobTitle}</Link>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">{j.companyName} <PlatformTag platform={j.platform} /></div>
                    {!j.descriptionComplete && <div className="text-xs text-amber-700">Teaser only, full description needed</div>}
                  </td>
                  <td className="td whitespace-nowrap">{salaryLabel(j.salary)}</td>
                  <td className="td whitespace-nowrap">{j.requiredExperience ?? (j.requiredExperienceMinYears != null ? `${j.requiredExperienceMinYears}+ yrs` : "—")}</td>
                  <td className="td">{j.location ?? "—"}<div className="text-xs capitalize text-slate-500">{j.workMode}</div></td>
                  <td className="td"><StatusBadge status={j.status} /></td>
                  <td className="td whitespace-nowrap text-xs text-slate-500">{formatDate(j.discoveredAt)}</td>
                  <td className="td">
                    <div className="flex gap-1">
                      {["Discovered", "Action Required"].includes(j.status) && <form action={shortlistJob}><input type="hidden" name="id" value={j.id} /><button className="btn-secondary !px-2 !py-1 text-xs">Shortlist</button></form>}
                      {!["Rejected", "Applied", "Interview Scheduled", "Offer Received"].includes(j.status) && <form action={rejectJob}><input type="hidden" name="id" value={j.id} /><button className="btn-danger !px-2 !py-1 text-xs">Reject</button></form>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {total > 50 && (
        <div className="mt-4 flex justify-between text-sm">
          {page > 1 ? <Link className="text-indigo-600" href={{ query: { ...sp, page: page - 1 } }}>← Previous</Link> : <span />}
          {page * 50 < total && <Link className="text-indigo-600" href={{ query: { ...sp, page: page + 1 } }}>Next →</Link>}
        </div>
      )}
    </>
  );
}
