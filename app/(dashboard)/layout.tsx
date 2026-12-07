import { connection } from "next/server";
import { Sidebar } from "@/components/Sidebar";
import { authEnabled, requireAuth } from "@/lib/server/auth";
import { repos } from "@/lib/server/data";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await connection(); // live data and auth: always render per request
  await requireAuth();
  const r = repos();
  const actions = r.humanActions.list("open").length;
  const unread = r.notifications.list(50, true).length;
  return (
    <div className="flex min-h-screen">
      <Sidebar actionCount={actions} unread={unread} />
      <main className="min-w-0 flex-1 px-8 py-6">
        {!authEnabled() && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
            Dashboard password is not set. Fine on your own machine; set DASHBOARD_PASSWORD before exposing this anywhere.
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
