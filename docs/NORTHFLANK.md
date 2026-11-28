# Deploying Askmedi on Northflank

Askmedi ships as **one container**: the Node.js API, which also serves the built React app. The `Dockerfile` in the repository root builds it.

## 1. Before you start
- This repository on GitHub (`pramahosting/Askmedi`), with your GitHub account linked to Northflank.
- A Northflank project.
- Optional now, set later in Admin Console: Groq API key, SMTP, PayPal.

## 2. Create the database
1. In the project: **Create new > Addon > PostgreSQL** (version 16 is fine). A small plan is enough to start.
2. Turn on backups for the add-on.
3. Under the add-on's **Connection details**, note the connection string (`postgresql://...`). You will link it as `DATABASE_URL` in step 4.

Neon or any other PostgreSQL 14+ works too. Use its connection string as `DATABASE_URL`. SSL is turned on automatically for Neon or when the URL has `sslmode=require`. Set `DB_SSL=true` to force it.

## 3. Create the service
1. **Create new > Service > Combined service** (build and deploy from Git).
2. Repository `pramahosting/Askmedi`, branch `main`.
3. Build type **Dockerfile**. Dockerfile path `/Dockerfile`, build context `/`.
4. Port **8000**, protocol **HTTP**, **publicly exposed** (Northflank adds HTTPS and a `*.code.run` address).
5. Health checks (liveness and readiness): HTTP `GET /api/v1/health` on port 8000. This check does not touch the database, so it will not keep a serverless database awake. `GET /api/v1/health?deep=1` also checks the database.
6. Resources: 0.5 vCPU and 512 MB memory is enough to start. You can run more than one instance, because sessions are signed cookies and all data is in PostgreSQL.

## 4. Environment variables (put them in a Northflank secret group linked to the service)

| Name | Value |
|---|---|
| `DATABASE_URL` | the PostgreSQL connection string (you can link the add-on's `POSTGRES_URI` / connection string variable directly) |
| `FRONTEND_ORIGIN` | the public address, `https://...`, no trailing slash (e.g. `https://askmedi.com.au` or the `*.code.run` address) |
| `AUTH_SECRET` | random string, 40+ characters. It signs sessions; changing it signs everyone out |
| `ADMIN_EMAIL` | administrator sign-in: an email address or a plain username such as `admin` |
| `ADMIN_PASSWORD` | administrator password, 8+ characters with letters and numbers. Mark it as a secret |
| `SETTINGS_ENCRYPTION_KEY` | another random string. It encrypts secrets saved in Admin Console. **Do not lose or change it**, or saved secrets must be re-entered |

Generate random strings with, for example, `node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"`.

Optional: `GROQ_API_KEY`, `GROQ_MODEL`, `SMTP_*`, `PAYPAL_*` (see `.env.example`). Anything set in Admin Console takes priority over these.

`HOSTED=true`, `APP_ENV=production`, `PORT=8000` and `LOAD_SAMPLE_DATA=false` are already set in the image. In HOSTED mode the service **refuses to start**, and prints the reason in the log, if a required variable is missing or still uses a demo value. Database tables are created and upgraded automatically every time the container starts.

## 5. After the first deploy
1. Open the public address and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Go to **Admin**.
2. **Settings > Email (SMTP)**: sign-up and reset codes need it. Use *Send a test email*.
3. **Settings > AI (Groq)**: paste the key and choose the model. Use *Test connection*. The Ask Medi button appears once it works.
4. **Settings > Payments (PayPal)**: start with sandbox credentials. Switch the mode to `live` with live credentials when ready.
5. **Import / export**: download a template, or upload the old Askmedi CSV templates (their column names are recognised). Use *Check file* before *Import*.
6. Add your domain under the service's **Domains** tab, point DNS at the target Northflank shows, then update `FRONTEND_ORIGIN` to the domain.

## 6. Updating
Push to `main`. Northflank rebuilds and rolls out the new container. Migrations in `backend/migrations` run automatically on start.

## 7. Notes
- Uploaded photos are stored in PostgreSQL (4 MB per image), so no volume is needed.
- The claim-expiry check runs hourly inside the service. Expired paid plans drop back to Basic.
- Back up the database: enable add-on backups, or `pg_dump` on a schedule.
