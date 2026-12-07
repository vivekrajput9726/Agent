import Link from "next/link";
import { checkEmailNow, resolveAction } from "@/app/actions";
import { Empty, PageHeader, Section, formatDate } from "@/components/ui";
import { repos } from "@/lib/server/data";

export default async function MonitorPage() {
  const r = repos();
  const running = r.agentLogs.runningRuns();
  const runs = r.agentLogs.recentRuns(30);
  const actions = r.humanActions.list("open");
  const analyzing = r.applications.list({ statuses: ["Analyzing", "Applying"], limit: 20 });
  const failures = r.attempts.recentFailures(20);
  const logs = r.agentLogs.recentLogs(150);
  const commands = r.commands.recent(15);
  const audit = r.audit.recent(100);
  const levelTone: Record<string, string> = { error: "text-rose-700", warn: "text-amber-700", info: "text-slate-700", debug: "text-slate-400" };
  return (
    <>
      <PageHeader title="Agent Monitoring" subtitle={running.length ? `${running.length} agent run(s) in progress` : "Idle"} actions={<form action={checkEmailNow}><button className="btn-secondary">Check email now</button></form>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={`Required human actions (${actions.length})`}>
          {actions.length === 0 ? <Empty>Nothing needs you.</Empty> : (
            <ul className="divide-y divide-slate-100">
              {actions.map((a) => (
                <li key={a.id} className="space-y-1 px-4 py-3 text-sm">
                  <div className="flex justify-between"><span className="text-xs font-medium uppercase text-amber-700">{a.type.replaceAll("_", " ")}</span><span className="text-xs text-slate-400">{formatDate(a.createdAt, true)}</span></div>
                  <div>{a.message}</div>
                  <div className="flex gap-3 text-xs">
                    {a.applicationId && <Link className="text-indigo-600" href={`/jobs/${a.applicationId}`}>Open job</Link>}
                    <form action={resolveAction}><input type="hidden" name="id" value={a.id} /><button className="text-indigo-600">Done</button></form>
                    <form action={resolveAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="dismissed" /><button className="text-slate-500">Dismiss</button></form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <div className="space-y-6">
          <Section title="Current activity">
            <ul className="divide-y divide-slate-100 text-sm">
              {running.map((x) => <li key={x.id} className="px-4 py-2">⏳ {x.agent} · {x.trigger} · since {formatDate(x.startedAt, true)}</li>)}
              {analyzing.map((a) => <li key={a.id} className="px-4 py-2"><Link className="text-indigo-600" href={`/jobs/${a.id}`}>{a.status}: {a.jobTitle} @ {a.companyName}</Link></li>)}
              {running.length + analyzing.length === 0 && <li className="px-4 py-3 text-slate-500">No agents running.</li>}
            </ul>
          </Section>
          <Section title="Failed automation">
            {failures.length === 0 ? <Empty>No failures.</Empty> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {failures.map((f) => <li key={f.id} className="px-4 py-2"><Link className="text-indigo-600" href={`/jobs/${f.applicationId}`}>#{f.applicationId}</Link> <span className="text-xs text-slate-500">{formatDate(f.startedAt, true)} · {f.outcome}</span><div className="text-xs text-rose-700">{f.error}</div></li>)}
              </ul>
            )}
          </Section>
        </div>
        <Section title="Agent runs">
          <table className="w-full"><tbody className="divide-y divide-slate-100">
            {runs.map((x) => (
              <tr key={x.id}>
                <td className="td text-xs text-slate-500">{formatDate(x.startedAt, true)}</td>
                <td className="td text-xs font-medium">{x.agent}</td>
                <td className={`td text-xs ${x.status === "failed" ? "text-rose-700" : x.status === "running" ? "text-indigo-600" : "text-emerald-700"}`}>{x.status}</td>
                <td className="td text-xs">{x.summary ?? x.error}</td>
              </tr>
            ))}
          </tbody></table>
        </Section>
        <Section title="Command queue">
          <table className="w-full"><tbody className="divide-y divide-slate-100">
            {commands.map((c) => <tr key={c.id}><td className="td text-xs text-slate-500">{formatDate(c.createdAt, true)}</td><td className="td text-xs">{c.type}</td><td className="td text-xs">{c.status}</td><td className="td max-w-xs truncate text-xs text-slate-500">{c.result}</td></tr>)}
            {commands.length === 0 && <tr><td className="td text-sm text-slate-500">No commands yet. Start the worker with <code>npm run worker</code>.</td></tr>}
          </tbody></table>
        </Section>
      </div>
      <div className="mt-6">
        <Section title="Execution log">
          <div className="max-h-[28rem] overflow-auto font-mono text-xs">
            {logs.map((l) => (
              <div key={l.id} className={`flex gap-3 border-b border-slate-50 px-4 py-1 ${levelTone[l.level] ?? ""}`}>
                <span className="shrink-0 text-slate-400">{formatDate(l.createdAt, true)}</span><span className="w-52 shrink-0">{l.agent}</span><span>{l.message}</span>
              </div>
            ))}
          </div>
        </Section>
      </div>
      <div className="mt-6">
        <Section title="Audit trail">
          {audit.length === 0 ? <Empty>No recorded actions yet.</Empty> : (
            <div className="max-h-[24rem] overflow-auto">
              <table className="w-full">
                <thead><tr><th className="th">When</th><th className="th">Who</th><th className="th">Action</th><th className="th">Target</th></tr></thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id} className="border-t border-slate-100">
                      <td className="td whitespace-nowrap text-slate-500">{formatDate(a.createdAt, true)}</td>
                      <td className="td">{a.actor}</td>
                      <td className="td font-mono text-xs">{a.action}</td>
                      <td className="td text-slate-500">{a.target ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </>
  );
}
