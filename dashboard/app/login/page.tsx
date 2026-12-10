import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { isLoggedIn, loginEnabled } from "@/lib/auth";

export const metadata = { title: "Log in · Switchboard" };

export default async function LoginPage() {
  if (await isLoggedIn()) redirect("/keys");

  return (
    <div className="mx-auto max-w-sm">
      <section className="panel p-6 sm:p-8">
        <h1 className="text-lg font-semibold">Log in</h1>
        {loginEnabled() ? (
          <>
            <p className="mt-1 text-sm text-muted">Creating and revoking keys needs the admin password. Everything else is open to view.</p>
            <LoginForm />
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">
            Login isn&apos;t set up on this dashboard, so keys can&apos;t be changed here. To turn it on, set DASHBOARD_PASSWORD
            and DASHBOARD_SESSION_SECRET (see dashboard/.env.example).
          </p>
        )}
      </section>
    </div>
  );
}
