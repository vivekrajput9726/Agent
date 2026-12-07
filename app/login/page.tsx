import { redirect } from "next/navigation";
import { login } from "@/lib/server/auth";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  async function doLogin(formData: FormData) {
    "use server";
    const ok = await login(String(formData.get("password") ?? ""));
    redirect(ok ? "/" : "/login?error=1");
  }
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <form action={doLogin} className="card w-full max-w-sm space-y-4 p-6">
        <div>
          <h1 className="text-lg font-semibold">Job Agent</h1>
          <p className="text-sm text-slate-500">Enter your dashboard password.</p>
        </div>
        <input className="input" type="password" name="password" autoFocus required autoComplete="current-password" />
        {sp.error && <p className="text-sm text-rose-600">Wrong password.</p>}
        <button className="btn-primary w-full">Sign in</button>
      </form>
    </div>
  );
}
