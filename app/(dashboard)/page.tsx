import Link from "next/link";
import { runDiscoveryNow, sendSummaryNow, markNotificationRead } from "@/app/actions";
import { startOfTodayIST } from "@/agents/submission";
import { Empty, PageHeader, PlatformTag, ScoreBadge, Section, StatCard, StatusBadge, formatDate } from "@/components/ui";
import { repos } from "@/lib/server/data";

export default async function OverviewPage() {
  const r = repos();
  const today = startOfTodayIST();
  const a = r.applications;
  const stats = {
    discoveredToday: a.count({ discoveredSince: today }),
    matched: a.count({ discoveredSince: today, minScore: 70 }),
    submitted: a.count({ statuses: ["Applied", "Submission Unverified", "Interview Scheduled", "Offer Received"] }),
    successful: a.count({ statuses: ["Applied", "Interview Scheduled", "Offer Received"] }),
    actionRequired: r.humanActions.list("open").length,
    interviews: a.count({ statuses: ["Interview Scheduled"] }),
    offers: a.count({ statuses: ["Offer Received"] }),
    submittedToday: a.countSubmittedSince(today),
  };
  const settings = r.settings.get();
  const top = a.list({ statuses: ["Shortlisted", "Resume Prepared", "Ready to Apply"], orderBy: "score", limit: 8 });
  const actions = r.humanActions.list("open").slice(0, 6);
  const notes = r.notifications.list(8);
  const running = r.agentLogs.runningRuns();
  const profile = r.profiles.get();

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={`Today: ${stats.submittedToday}/${settings.applications.dailyLimit} applications · Autonomous submission ${settings.applications.autonomousSubmission ? "ON" : "OFF"}`}
        actions={<>
          <form action={sendSummaryNow}><button className="btn-secondary">Send summary</button></form>
          <form action={runDiscoveryNow}><button className="btn-primary">Run discovery now</button></form>
        </>}
      />
      {!profile.confirmedByCandidateAt && (
        <div className="mb-4 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          Review and confirm your profile before the agent applies anywhere. <Link href="/profile" className="font-medium underline">Open profile</Link>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
        <StatCard label="Discovered today" value={stats.discoveredToday} href="/jobs" />
        <StatCard label="Matched (70+)" value={stats.matched} tone="indigo" href="/jobs?minScore=70" />
        <StatCard label="Submitted" value={stats.submitted} tone="violet" href="/applications" />
        <StatCard label="Verified" value={stats.successful} tone="emerald" href="/applications" />
        <StatCard label="Need you" value={stats.actionRequired} tone="amber" href="/monitor" />
        <StatCard label="Interviews" value={stats.interviews} tone="emerald" href="/applications?status=Interview+Scheduled" />
        <StatCard label="Offers" value={stats.offers} tone="emerald" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section title="Top matches in the pipeline">
            {top.length === 0 ? <Empty>No shortlisted jobs yet. Run discovery or add company boards in Settings.</Empty> : (
              <table className="w-full">
                <tbody className="divide-y divide-slate-100">
                  {top.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="td"><ScoreBadge score={j.matchScore} band={j.matchBand} /></td>
                      <td className="td"><Link href={`/jobs/${j.id}`} className="font-medium hover:underline">{j.jobTitle}</Link><div className="text-xs text-slate-500">{j.companyName} · {j.location ?? "—"}</div></td>
                      <td className="td"><PlatformTag platform={j.platform} /></td>
                      <td className="td"><StatusBadge status={j.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </div>
        <div className="space-y-6">
          <Section title="Needs your attention" actions={<Link href="/monitor" className="text-xs text-indigo-600">All</Link>}>
            {actions.length === 0 ? <Empty>Nothing right now.</Empty> : (
              <ul className="divide-y divide-slate-100">
                {actions.map((x) => (
                  <li key={x.id} className="px-4 py-3 text-sm">
                    <div className="text-xs font-medium uppercase text-amber-700">{x.type.replaceAll("_", " ")}</div>
                    <div>{x.message}</div>
                    {x.applicationId && <Link className="text-xs text-indigo-600" href={`/jobs/${x.applicationId}`}>Open job</Link>}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Agent activity">
            <div className="px-4 py-3 text-sm">{running.length ? running.map((x) => <div key={x.id}>⏳ {x.agent} ({x.trigger})</div>) : <span className="text-slate-500">Idle</span>}</div>
          </Section>
          <Section title="Notifications">
            {notes.length === 0 ? <Empty>No notifications.</Empty> : (
              <ul className="divide-y divide-slate-100">
                {notes.map((n) => (
                  <li key={n.id} className={`px-4 py-3 text-sm ${n.read ? "text-slate-500" : ""}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium">{n.title}</div>
                      {!n.read && <form action={markNotificationRead}><input type="hidden" name="id" value={n.id} /><button className="text-xs text-indigo-600">Mark read</button></form>}
                    </div>
                    <pre className="mt-1 whitespace-pre-wrap font-sans text-xs">{n.body}</pre>
                    <div className="mt-1 text-xs text-slate-400">{formatDate(n.createdAt, true)}</div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
