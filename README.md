# Askmedi 2.0

Askmedi is a healthcare directory and ratings site: find, compare and rate **doctors**, **medical facilities**, **alternative treatment centres**, **alternative practitioners** and **medical tourism providers**. Providers claim and manage their listings on Basic, Standard and Premium plans. **Ask Medi**, an AI assistant built on Groq and LangChain, turns plain-language needs into a directory search.

This is a rebuild of the original ASP.NET MVC / SQL Server Askmedi. It uses:

| Layer | Technology |
|---|---|
| Web app | React 19, Vite, React Router, Leaflet (OpenStreetMap) |
| API | Node.js 20+ (Express 5), plain JavaScript (ES modules) |
| Database | PostgreSQL (Northflank add-on, Neon, or any Postgres 14+). For local runs, an embedded PostgreSQL (PGlite) is built in, so there is nothing to install. |
| AI | Groq models through LangChain JS (`@langchain/groq`) |
| Payments | PayPal Checkout (Orders v2) |
| Email | SMTP (any provider) |

See [docs/FEATURES.md](docs/FEATURES.md) for the full feature list and how each legacy feature maps to the new app.

## Quick start (Windows)

1. Install **Node.js 20 or later** (LTS) from https://nodejs.org.
2. Double-click **`app.cmd`**.
   On first launch it installs the packages (internet needed), builds the web app, creates the local database with sample data, starts the server and opens http://localhost:8000.
3. Sign in as the administrator. Without a `.env` file this is **admin@askmedi.local** / **admin12345**. To use your own login, put `ADMIN_EMAIL=admin` (an email or a plain username) and `ADMIN_PASSWORD=...` (8+ characters, letters and numbers) in a `.env` file in the Askmedi folder and start app.cmd: the new admin is created and the demo admin is switched off. To change the admin password later, edit `.env` and run **app-reset-admin.cmd**.

- `app-stop.cmd` stops the app. `app-logs.cmd` shows the logs (also in `docs\logs`).
- `app.cmd -Rebuild` forces a fresh build of the web app.
- Your local database is kept in `%LOCALAPPDATA%\Askmedi\data`, outside the app folder, so replacing the app with a new version keeps your data. Set `ASKMEDI_DATA_DIR` to put it elsewhere.
- To use a real PostgreSQL database locally, copy `.env.example` to `.env` and set `DATABASE_URL`.
- Without SMTP, emails (sign-up and reset codes) are not sent. On a local computer the code appears on screen and in the server log instead.
- Without PayPal, paid plans are **simulated** on a local computer so you can try the flow. A hosted server refuses them until PayPal is set up.

## Development (any OS)

```bash
cd backend && npm install && npm run dev        # API on http://127.0.0.1:8000 (embedded database)
cd frontend && npm install && npm run dev       # web app on http://127.0.0.1:5173 (proxies /api to 8000)
cd backend && npm test                          # end-to-end API tests (in-memory database)
DATABASE_URL=postgresql://... npm test          # same tests against a real PostgreSQL (use an empty database)
```

## Configure (Admin Console > Settings)

| Area | What to set |
|---|---|
| AI (Groq) | API key from console.groq.com (starts with `gsk_`), model such as `llama-3.3-70b-versatile`. Use *Test connection*. |
| Email (SMTP) | Host, port, user, password, from-address. Use *Send a test email*. |
| Payments (PayPal) | REST app client ID and secret from developer.paypal.com; mode `sandbox` first, then `live`. |
| Plans and moderation | Standard / Premium prices, auto-approve free claims, hold new reviews for approval. |
| Site | Name, tagline, support email, currency, map tile URL. |

Secrets are stored encrypted (AES-256-GCM, key from `SETTINGS_ENCRYPTION_KEY`) and are never sent back to the browser. They can also be supplied as environment variables (see `.env.example`).

## Deploy on Northflank

One container (web app + API) built from the root `Dockerfile`, plus a PostgreSQL add-on. Step by step: [docs/NORTHFLANK.md](docs/NORTHFLANK.md).

## GitHub

The code lives at https://github.com/pramahosting/Askmedi. To work on it on your own computer:

```bash
git clone https://github.com/pramahosting/Askmedi.git
cd Askmedi
app.cmd            (Windows)   or see "Development" above
```

If you start from the zip instead: unzip, then `git init`, `git add .`, `git commit -m "Askmedi 2.0"`, `git remote add origin https://github.com/pramahosting/Askmedi.git`, `git pull --rebase origin main`, `git push -u origin main`.

## Australian suburbs data

`backend/data/au_localities.csv` (suburb, state, postcode, latitude, longitude) is loaded into the `au_localities` table on first start. It comes from the npm package aus-postcode-suburbs 1.3.2 (ISC licence), delivery areas only, with shopping-centre pseudo-suburbs removed. API: `GET /api/v1/places/countries`, `/places/suburbs?q=&state=`, `/places/nearest?lat=&lng=`.

## Folder layout

```
app.cmd  app-stop.cmd  app-logs.cmd       Windows launchers (double-click)
start-local.ps1  stop-local.ps1           used by the launchers
Dockerfile  .env.example                  deployment image and configuration names
backend/                                  Node.js API
  src/server.js                           app setup, health check, static web app
  src/catalog.js                          listing types, rating categories, fields, plans
  src/routes/                             auth, public, owner (/my), admin, ai
  src/services/                           profiles/search, settings, mail, PayPal, claims, CSV import
  src/ai/groq.js                          LangChain + Groq: Ask Medi, review summaries, profile drafts
  migrations/                             SQL schema (applied automatically on start)
  test/                                   end-to-end API tests
frontend/                                 React web app (src/pages, src/components, src/admin)
docs/                                     guides, legacy CSV templates, runtime logs
```
