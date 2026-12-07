import Link from "next/link";
import { notFound } from "next/navigation";
import { approveAndSubmit, markAppliedByUser, prepareApplication, rejectJob, resolveAction, saveJobDescription, setStatus, shortlistJob } from "@/app/actions";
import { ApplicationSubmissionAgent } from "@/agents/submission";
import { FLOWS } from "@/automation/platformFlows";
import { PageHeader, PlatformTag, ScoreBadge, Section, StatusBadge, formatDate, salaryLabel } from "@/components/ui";
import { repos } from "@/lib/server/data";
import { APPLICATION_STATUSES } from "@/types/domain";

export default async function JobDetailPage({ params }: PageProps<"/jobs/[id]">) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  const r = repos();
  const app = Number.isInteger(id) ? r.applications.get(id) : null;
  if (!app) notFound();
  const flow = FLOWS[app.platform];
  const actions = r.humanActions.openForApplication(id);
  const kit = actions.find((a) => a.type === "user_submit_required");
  const resumes = r.resumes.listForApplication(id);
  const attempts = r.attempts.listForApplication(id);
  const gates = ApplicationSubmissionAgent.gates({ applicationId: id }, { repos: r });
  const userGates = ApplicationSubmissionAgent.gates({ applicationId: id, approvedByUser: true }, { repos: r });
  const submitted = ["Applied", "Submission Unverified", "Interview Scheduled", "Offer Received"].includes(app.status);

  return (
    <>
      <div className="mb-2 text-sm"><Link href="/jobs" className="text-indigo-600">← Jobs</Link></div>
      <PageHeader
        title={app.jobTitle}
        subtitle={`${app.companyName} · ${app.location ?? "Location not stated"} · ${app.workMode} · ${salaryLabel(app.salary)}`}
        actions={<>
          <a href={app.jobUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary">Open listing ↗</a>
          {!submitted && app.status !== "Rejected" && <form action={rejectJob}><input type="hidden" name="id" value={id} /><button className="btn-danger">Reject</button></form>}
        </>}
      />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <StatusBadge status={app.status} /><PlatformTag platform={app.platform} /><ScoreBadge score={app.matchScore} band={app.matchBand} />
        {app.actionReason && <span className="text-sm text-slate-600">{app.actionReason}</span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="Why this score">
            <pre className="whitespace-pre-wrap px-4 py-3 font-sans text-sm">{app.matchExplanation ?? "Not scored yet."}</pre>
          </Section>

          {!app.descriptionComplete && (
            <Section title="Add the full job description">
              <form action={saveJobDescription} className="space-y-3 p-4">
                <p className="text-sm text-slate-600">This job came from an alert email, which only has a teaser. Open the listing, copy the full description and paste it here. The job will be re-scored.</p>
                <input type="hidden" name="id" value={id} />
                <textarea name="description" className="input h-48 font-mono text-xs" required minLength={100} />
                <input name="salary" className="input" placeholder="Salary if shown (e.g. 10-14 LPA)" />
                <button className="btn-primary">Save and re-score</button>
              </form>
            </Section>
          )}

          {kit && (
            <Section title={`Apply on ${app.platform} yourself`}>
              <div className="space-y-3 p-4 text-sm">
                <p>{kit.message}</p>
                {app.customizedResumePath && resumes[0] && <a className="btn-secondary" href={`/api/files/resume/${resumes[0].id}`}>Download tailored resume</a>}
                <table className="w-full"><tbody className="divide-y divide-slate-100">
                  {((kit.details?.answers as Array<{ label: string; value: string }>) ?? []).map((a) => (
                    <tr key={a.label}><td className="td w-48 text-slate-500">{a.label}</td><td className="td font-mono text-xs select-all">{a.value}</td></tr>
                  ))}
                </tbody></table>
                <form action={markAppliedByUser} className="flex gap-2">
                  <input type="hidden" name="id" value={id} />
                  <input name="reference" className="input max-w-xs" placeholder="Reference no. (optional)" />
                  <button className="btn-primary">I&apos;ve applied</button>
                </form>
              </div>
            </Section>
          )}

          <Section title="Job description">
            <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap px-4 py-3 font-sans text-sm">{app.jobDescription ?? "—"}</pre>
            {app.companyInfo && <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">{app.companyInfo}</div>}
          </Section>

          <Section title="Application attempts">
            {attempts.length === 0 ? <div className="px-4 py-3 text-sm text-slate-500">None yet.</div> : (
              <table className="w-full"><tbody className="divide-y divide-slate-100">
                {attempts.map((t) => (
                  <tr key={t.id}>
                    <td className="td text-xs text-slate-500">{formatDate(t.startedAt, true)}</td>
                    <td className="td">{t.outcome ?? "running"}{t.submitClicked && <span className="ml-2 text-xs text-violet-700">submit clicked</span>}</td>
                    <td className="td text-xs text-rose-700">{t.error}</td>
                    <td className="td">{t.screenshotPath && <a className="text-xs text-indigo-600" href={`/api/files/screenshot/${t.id}`} target="_blank">Screenshot</a>}</td>
                  </tr>
                ))}
              </tbody></table>
            )}
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Next step">
            <div className="space-y-3 p-4 text-sm">
              {["Discovered", "Action Required"].includes(app.status) && app.matchScore != null && (
                <form action={shortlistJob}><input type="hidden" name="id" value={id} /><button className="btn-secondary w-full">Shortlist</button></form>
              )}
              {!submitted && app.status !== "Rejected" && app.descriptionComplete && (
                <form action={prepareApplication}><input type="hidden" name="id" value={id} />
                  <button className="btn-secondary w-full">{flow.mode === "kit" ? "Prepare resume and answers" : "Tailor resume and fill the form"}</button>
                </form>
              )}
              {flow.submitMode === "auto_allowed" && !submitted && app.status !== "Rejected" && (
                <form action={approveAndSubmit} className="space-y-2">
                  <input type="hidden" name="id" value={id} />
                  <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="confirm" value="yes" required /> I approve submitting this application with my verified profile and tailored resume.</label>
                  <button className="btn-primary w-full" disabled={userGates.some((g) => !/status is|prepared form/.test(g))}>Approve and submit</button>
                </form>
              )}
              {flow.submitMode === "auto_allowed" && !submitted && gates.length > 0 && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <div className="mb-1 font-medium">Won&apos;t auto-submit because:</div>
                  <ul className="list-disc pl-4">{gates.map((g) => <li key={g}>{g}</li>)}</ul>
                </div>
              )}
              {flow.mode === "kit" && <p className="text-xs text-slate-500">{app.platform} doesn&apos;t allow automated applying. The agent prepares everything; you submit on the site.</p>}
              <form action={setStatus} className="flex gap-2 border-t border-slate-100 pt-3">
                <input type="hidden" name="id" value={id} />
                <select name="status" className="input" defaultValue={app.status}>{APPLICATION_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                <button className="btn-secondary">Set</button>
              </form>
            </div>
          </Section>

          {actions.length > 0 && (
            <Section title="Needs you">
              <ul className="divide-y divide-slate-100">
                {actions.map((a) => (
                  <li key={a.id} className="space-y-1 px-4 py-3 text-sm">
                    <div className="text-xs font-medium uppercase text-amber-700">{a.type.replaceAll("_", " ")}</div>
                    <div>{a.message}</div>
                    {Array.isArray(a.details?.items) && <ul className="list-disc pl-4 text-xs">{(a.details!.items as string[]).map((i) => <li key={i}>{i}</li>)}</ul>}
                    <form action={resolveAction}><input type="hidden" name="id" value={a.id} /><button className="text-xs text-indigo-600">Mark done</button></form>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Submission">
            <dl className="space-y-2 px-4 py-3 text-sm">
              <div><dt className="label">Applied on</dt><dd>{formatDate(app.applicationDate, true)}</dd></div>
              <div><dt className="label">Verification</dt><dd>{app.verificationMethod ?? "—"}</dd></div>
              <div><dt className="label">Reference</dt><dd className="font-mono">{app.applicationReferenceId ?? "—"}</dd></div>
              <div><dt className="label">Confirmation</dt><dd className="text-xs">{app.submissionConfirmation ?? "—"}</dd></div>
            </dl>
          </Section>

          <Section title="Resume versions">
            {resumes.length === 0 ? <div className="px-4 py-3 text-sm text-slate-500">Not tailored yet.</div> : (
              <ul className="divide-y divide-slate-100">
                {resumes.map((v) => (
                  <li key={v.id} className="px-4 py-3 text-sm">
                    <a className="font-medium text-indigo-600" href={`/api/files/resume/${v.id}`}>v{v.id} PDF</a>
                    <span className="ml-2 text-xs text-slate-500">{formatDate(v.createdAt, true)}</span>
                    {v.keywords.length > 0 && <div className="mt-1 text-xs text-slate-500">Keywords: {v.keywords.join(", ")}</div>}
                    {v.changeNotes && <pre className="mt-1 whitespace-pre-wrap font-sans text-xs text-slate-600">{v.changeNotes}</pre>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {app.errorLog && (
            <Section title="Errors">
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap px-4 py-3 text-xs text-rose-700">{app.errorLog}</pre>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}
