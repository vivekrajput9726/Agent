import Link from "next/link";
import { Empty, PageHeader, PlatformTag, StatusBadge, formatDate } from "@/components/ui";
import { repos } from "@/lib/server/data";
import type { ApplicationStatus } from "@/types/domain";

const SUBMITTED: ApplicationStatus[] = ["Applied", "Submission Unverified", "Interview Scheduled", "Offer Received", "Rejected"];

export default async function ApplicationsPage({ searchParams }: PageProps<"/applications">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? (sp.status as ApplicationStatus) : undefined;
  const r = repos();
  const apps = r.applications.list({ statuses: status ? [status] : SUBMITTED, orderBy: "updated", limit: 500 }).filter((a) => a.applicationDate);
  return (
    <>
      <PageHeader title="Application History" subtitle={`${apps.length} submitted application${apps.length === 1 ? "" : "s"}`} />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/applications" className={`rounded-full px-3 py-1 ${!status ? "bg-indigo-600 text-white" : "bg-white ring-1 ring-slate-200"}`}>All</Link>
        {SUBMITTED.map((s) => <Link key={s} href={`/applications?status=${encodeURIComponent(s)}`} className={`rounded-full px-3 py-1 ${status === s ? "bg-indigo-600 text-white" : "bg-white ring-1 ring-slate-200"}`}>{s}</Link>)}
      </div>
      <div className="card overflow-x-auto">
        {apps.length === 0 ? <Empty>No applications yet.</Empty> : (
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50"><tr>
              <th className="th">Company</th><th className="th">Role</th><th className="th">Platform</th><th className="th">Applied</th><th className="th">Resume</th><th className="th">Verification</th><th className="th">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {apps.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="td font-medium">{a.companyName}</td>
                  <td className="td"><Link href={`/jobs/${a.id}`} className="hover:underline">{a.jobTitle}</Link></td>
                  <td className="td"><PlatformTag platform={a.platform} /></td>
                  <td className="td whitespace-nowrap">{formatDate(a.applicationDate, true)}</td>
                  <td className="td">{a.resumeVersionId ? <a className="text-indigo-600" href={`/api/files/resume/${a.resumeVersionId}`}>v{a.resumeVersionId}</a> : "—"}</td>
                  <td className="td text-xs">{a.verificationMethod ?? (a.status === "Submission Unverified" ? <span className="text-amber-700">unverified</span> : "—")}{a.applicationReferenceId && <div className="font-mono">{a.applicationReferenceId}</div>}</td>
                  <td className="td"><StatusBadge status={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
