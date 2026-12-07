import { addManualJob } from "@/app/actions";
import { PageHeader } from "@/components/ui";

export default function NewJobPage() {
  return (
    <>
      <PageHeader title="Add a job" subtitle="Paste a job you found anywhere. It will be scored like any other." />
      <form action={addManualJob} className="card grid max-w-3xl gap-4 p-6 md:grid-cols-2">
        <div className="md:col-span-2"><label className="label">Job URL</label><input className="input" name="url" type="url" required /></div>
        <div><label className="label">Title</label><input className="input" name="title" required /></div>
        <div><label className="label">Company</label><input className="input" name="company" required /></div>
        <div><label className="label">Location</label><input className="input" name="location" placeholder="e.g. Pune (Hybrid) or Remote, India" /></div>
        <div><label className="label">Salary (if shown)</label><input className="input" name="salary" placeholder="e.g. 12-18 LPA" /></div>
        <div className="md:col-span-2"><label className="label">Full job description</label><textarea className="input h-64 font-mono text-xs" name="description" required minLength={100} /></div>
        <div className="md:col-span-2"><button className="btn-primary">Add and score</button></div>
      </form>
    </>
  );
}
