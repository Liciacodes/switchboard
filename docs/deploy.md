# Deploying the demo (free tiers)

How the live demo is hosted, step by step:

| Part | Host | Built from |
|---|---|---|
| API | Render (free web service) | the repo's `Dockerfile` (its last stage, `render`) |
| Postgres | Supabase (free project) | migrations run by the API on every start |
| Redis | Upstash (free database) | used by the API, and by the dashboard's login limit |
| Dashboard | Vercel (Hobby) | `dashboard/` |

Pick one region and use it everywhere, e.g. Frankfurt (eu-central-1) or US East.

Paste secrets only into the hosting sites' settings. Use new secrets for a hosted demo, not the ones from your local `.env`.

## 1. Supabase (Postgres)

1. **New project**: give it a name and a strong database password (keep it in a password manager), choose your region and the Free plan.
2. Open the **Connect** button at the top of the project and choose **Session pooler**. It works over IPv4 on port 5432; the direct connection is IPv6 only. Copy the URI, put your password in, and add `?sslmode=require` at the end:

   ```
   postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

   If the password contains symbols such as `@`, `#` or `/`, URL-encode them, or use a password of letters and digits.
3. **Project Settings → Database → SSL Configuration → Download certificate**. This is Supabase's CA certificate. It is public, not a secret. Switchboard uses it to check that it is really talking to your database (see `DATABASE_CA_CERT` below).
4. Optional: in the same section, turn on **Enforce SSL**.

## 2. Upstash (Redis)

1. **Create database**: choose Redis, the same region and the Free plan. The free plan allows one database. The API and the dashboard share it, and their key names don't overlap (`cache:`, `rl:`, `sb:login-fail:`).
2. From the database page, copy:
   - the **Redis URL**, `rediss://default:<password>@<name>.upstash.io:6379`, for Render. It must start with `rediss://` (two s's): Upstash only accepts TLS, and the API refuses to start with `redis://` for an Upstash host.
   - the **REST URL** and **REST token**, for Vercel.

## 3. Render (API)

1. **New → Web Service**, connect GitHub and choose this repository.
2. Settings:
   - **Language:** Docker.
   - **Branch:** `main`.
   - **Region:** the one you picked.
   - **Instance type:** Free.
   - **Dockerfile path and build target:** leave as they are. The last stage, `render`, applies migrations and then starts the API.
3. **Health Check Path:** leave it empty. `/health` queries both Redis and Postgres, and repeated checks use up Upstash's monthly command quota.
4. Environment variables:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | The Supabase session pooler URI, ending in `?sslmode=require` |
   | `DATABASE_CA_CERT` | The whole contents of the downloaded `.crt` file, including the `BEGIN`/`END` lines |
   | `REDIS_URL` | The Upstash `rediss://…` URL |
   | `ADMIN_TOKEN` | A new random value of 32+ characters (command below) |
   | `TRUST_PROXY` | `true` |
   | `GROQ_API_KEY`, `GEMINI_API_KEY` | Keys made just for the demo (optional; a provider without a key is skipped) |

   Render sets `PORT` itself, and the image sets `NODE_ENV=production`.

   To generate a random value:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

5. **Deploy.** The log should show `applying database migrations` with `"verifyCa":true`, then `switchboard listening`.
6. Open `https://<service>.onrender.com/health`. It should answer `{"status":"ok","checks":{"postgres":"ok","redis":"ok"}}`.

Why the CA certificate is needed: Node's Postgres driver treats `sslmode=require` as "verify the certificate against the system's trusted CAs". Supabase signs its certificates with its own CA, so without `DATABASE_CA_CERT` the API can't connect: `/health` reports Postgres as `error`, with a "self-signed certificate in certificate chain" message in the log. Don't work around it by turning verification off.

## 4. Seed the hosted database (once, after step 3)

Run this from your own terminal at the repo root, after the first deploy has created the tables. In PowerShell:

```powershell
$env:DATABASE_URL = Read-Host "Supabase session pooler URL"   # not saved in your shell history
$env:DATABASE_CA_CERT = Get-Content -Raw "C:\path\to\the-downloaded.crt"
npm run seed:demo -- --yes --remote-host aws-0-<region>.pooler.supabase.com
Remove-Item Env:DATABASE_URL, Env:DATABASE_CA_CERT
```

Variables set in the shell take precedence over a local `.env`. The seed script's safety checks:

- It only accepts a database that isn't on localhost if `--remote-host` matches the host in `DATABASE_URL` exactly.
- It then asks you to type the host name, and refuses to run without an interactive terminal.
- The database must be empty. With `--reset`, it may hold only the demo keys.
- Everything is written in one transaction, so an error leaves the database unchanged.

**Refreshing the data.** The demo traffic covers the 30 days before seeding. After a few weeks, the 24-hour and 7-day views start to empty. Run the same commands with `--reset` added. That replaces the demo data, but only if the database holds nothing but the three demo keys. If you created other keys on the demo, the script deletes nothing and says so.

## 5. Vercel (dashboard)

1. **Add New → Project**: import this repository and set **Root Directory** to `dashboard`. Next.js is detected automatically.
2. Add these environment variables for **Production**, marking the secrets as Sensitive:

   | Variable | Value |
   |---|---|
   | `SWITCHBOARD_URL` | `https://<service>.onrender.com` |
   | `ADMIN_TOKEN` | The same value as on Render |
   | `DASHBOARD_PASSWORD` | A new password, 12+ characters (longer is better) |
   | `DASHBOARD_SESSION_SECRET` | A new random value, 32+ characters |
   | `UPSTASH_REDIS_REST_URL` | The Upstash REST URL |
   | `UPSTASH_REDIS_REST_TOKEN` | The Upstash REST token |
   | `DASHBOARD_DEMO` | `true` (shows the "Demo data" badge) |

3. **Deploy**, then check:
   - the badge and the data show;
   - you can log in on Keys, create a key, revoke it and log out;
   - a wrong password is refused.

Changing `DASHBOARD_PASSWORD` or `DASHBOARD_SESSION_SECRET` logs everyone out.

## Free-tier limits (as of December 2026)

Check each provider's pricing page for current numbers.

- **Render:**
  - The service sleeps after 15 minutes without traffic, and the next visit waits up to about a minute while it starts. Until then the dashboard shows "Switchboard is waking up".
  - You get 750 instance hours a month.
  - Render has said that keeping a free service awake with scheduled pings goes against its terms.
  - Free services can't use a pre-deploy command, which is why the `render` image runs migrations as it starts.
- **Supabase:**
  - Projects with low activity for 7 days are paused, with a warning email first. Restore the project from the Supabase dashboard.
  - 500 MB of database per project (the demo data is far smaller), and two free projects.
- **Upstash:** 500K commands a month, 256 MB, one free database.
- **Vercel Hobby:** for personal, non-commercial projects.

The API is public, but chat calls need a gateway key, and only the admin can create keys. Provider keys on Render are only used by calls made with such a key.
