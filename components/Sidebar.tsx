"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/jobs", label: "Job Discovery" },
  { href: "/applications", label: "Application History" },
  { href: "/resumes", label: "Resumes" },
  { href: "/profile", label: "Candidate Profile" },
  { href: "/monitor", label: "Agent Monitoring" },
  { href: "/settings", label: "Settings" },
];

export function Sidebar({ actionCount, unread }: { actionCount: number; unread: number }) {
  const path = usePathname();
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="px-5 py-5">
        <div className="text-base font-semibold">Job Agent</div>
        <div className="text-xs text-slate-500">Your autonomous job search</div>
      </div>
      <nav className="flex-1 space-y-0.5 px-3">
        {NAV.map((n) => {
          const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${active ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-50"}`}>
              {n.label}
              {n.href === "/monitor" && actionCount > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-xs font-semibold text-white">{actionCount}</span>}
              {n.href === "/" && unread > 0 && <span className="rounded-full bg-indigo-600 px-1.5 text-xs font-semibold text-white">{unread}</span>}
            </Link>
          );
        })}
      </nav>
      <form action="/logout" method="post" className="p-3">
        <button className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-500 hover:bg-slate-50">Sign out</button>
      </form>
    </aside>
  );
}
