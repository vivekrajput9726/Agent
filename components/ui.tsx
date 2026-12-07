import Link from "next/link";
import type { ReactNode } from "react";
import type { ApplicationStatus, MatchBand } from "@/types/domain";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, tone = "slate", href }: { label: string; value: number | string; hint?: string; tone?: "slate" | "indigo" | "emerald" | "amber" | "rose" | "violet"; href?: string }) {
  const tones: Record<string, string> = {
    slate: "text-slate-900", indigo: "text-indigo-600", emerald: "text-emerald-600", amber: "text-amber-600", rose: "text-rose-600", violet: "text-violet-600",
  };
  const body = (
    <div className="card p-4 transition hover:border-slate-300">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-2 text-3xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const STATUS_STYLES: Record<ApplicationStatus, string> = {
  Discovered: "bg-slate-100 text-slate-700",
  Analyzing: "bg-sky-100 text-sky-700",
  Shortlisted: "bg-indigo-100 text-indigo-700",
  "Resume Prepared": "bg-indigo-100 text-indigo-700",
  "Ready to Apply": "bg-violet-100 text-violet-700",
  Applying: "bg-violet-100 text-violet-700",
  Applied: "bg-emerald-100 text-emerald-700",
  "Submission Unverified": "bg-amber-100 text-amber-800",
  "Action Required": "bg-amber-100 text-amber-800",
  Rejected: "bg-rose-100 text-rose-700",
  "Interview Scheduled": "bg-teal-100 text-teal-700",
  "Offer Received": "bg-green-600 text-white",
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}>{status}</span>;
}

export function ScoreBadge({ score, band }: { score: number | null; band?: MatchBand | null }) {
  if (score == null) return <span className="text-xs text-slate-400">—</span>;
  const tone = score >= 90 ? "bg-emerald-600 text-white" : score >= 80 ? "bg-emerald-100 text-emerald-800" : score >= 70 ? "bg-sky-100 text-sky-800" : score >= 60 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600";
  return (
    <span title={band ?? undefined} className={`inline-flex min-w-10 justify-center rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${tone}`}>
      {score}%
    </span>
  );
}

export function PlatformTag({ platform }: { platform: string }) {
  const label: Record<string, string> = { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed", greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", manual: "Manual" };
  return <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-600">{label[platform] ?? platform}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-slate-500">{children}</div>;
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      <div>{children}</div>
    </section>
  );
}

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }) });
}

export function salaryLabel(s: { disclosed: boolean; minLpa: number | null; maxLpa: number | null; raw: string | null }): string {
  if (!s.disclosed) return "Not disclosed";
  if (s.minLpa != null && s.maxLpa != null && s.minLpa !== s.maxLpa) return `${s.minLpa}–${s.maxLpa} LPA`;
  return `${s.maxLpa ?? s.minLpa} LPA`;
}
