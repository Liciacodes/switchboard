import Link from "next/link";
import { CreateKeyForm } from "@/components/CreateKeyForm";
import { RevokeButton } from "@/components/RevokeButton";
import { isLoggedIn } from "@/lib/auth";
import { formatDateTime, formatNumber } from "@/lib/format";
import { listKeys, type ApiKey } from "@/lib/switchboard";

// Visitors see the list only. Creating and revoking keys needs the admin login
// (and the actions check it again themselves).
export default async function KeysPage() {
  const [keys, canManage] = await Promise.all([listKeys(), isLoggedIn()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Keys</h1>
        <p className="mt-1 text-sm text-muted">Times in UTC</p>
      </div>

      {canManage ? (
        <CreateKeyForm />
      ) : (
        <section className="panel flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <p className="text-sm text-muted">You&apos;re viewing as a visitor. Creating and revoking keys needs the admin login.</p>
          <Link
            href="/login"
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-control border border-line px-4 text-sm font-medium transition-colors duration-150 hover:bg-subtle"
          >
            Log in
          </Link>
        </section>
      )}

      <section className="panel">
        <h2 className="border-b border-line px-5 py-4 text-sm font-medium sm:px-6">
          {keys.length} {keys.length === 1 ? "key" : "keys"}
        </h2>
        {keys.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted sm:px-6">{canManage ? "No keys yet. Create one above." : "No keys yet."}</p>
        ) : (
          <ul className="divide-y divide-line">
            {keys.map((key) => (
              <KeyRow key={key.id} apiKey={key} canManage={canManage} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function KeyRow({ apiKey: k, canManage }: { apiKey: ApiKey; canManage: boolean }) {
  const revoked = k.revokedAt !== null;
  return (
    <li
      className={`grid gap-x-6 gap-y-2 px-5 py-4 transition-colors duration-150 hover:bg-subtle/60 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:px-6 ${revoked ? "text-muted" : ""}`}
    >
      <div className="min-w-0">
        <p className="truncate font-medium">{k.name}</p>
        <p className="mt-0.5 font-mono text-xs text-muted">{k.prefix}…</p>
      </div>
      <p className="text-sm tabular-nums">
        {k.rpmLimit === null && k.rpdLimit === null ? (
          <span className="text-muted">Default limits</span>
        ) : (
          <>
            {k.rpmLimit === null ? "default" : formatNumber(k.rpmLimit)}/min · {k.rpdLimit === null ? "default" : formatNumber(k.rpdLimit)}/day
          </>
        )}
      </p>
      <div className="text-xs text-muted tabular-nums">
        <p>Created {formatDateTime(k.createdAt)}</p>
        <p>{k.lastUsedAt ? `Last used ${formatDateTime(k.lastUsedAt)}` : "Never used"}</p>
      </div>
      <div className="flex items-center sm:justify-end">
        {revoked ? (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <span aria-hidden className="size-2 rounded-full bg-muted/50" />
            Revoked {formatDateTime(k.revokedAt!)}
          </span>
        ) : (
          <span className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-sm">
              <span aria-hidden className="size-2 rounded-full bg-ok" />
              Active
            </span>
            {canManage && <RevokeButton id={k.id} name={k.name} />}
          </span>
        )}
      </div>
    </li>
  );
}
