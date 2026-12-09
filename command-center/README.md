# TWX Command Center

A private, mobile-friendly web app for managing jobs, contacts, to-dos, recurring work, and a reusable **Skills Library** for AI assistant bots. Optimized for iPad, phone, and desktop.

- **Jobs**: number, name, GC/customer, location, status, contract value, % complete, key dates, notes, Dropbox path, and Procore link.
- **Contacts**: searchable, filterable by job, tagged to one or more jobs, with a bulk-import API for bots.
- **To-dos**: a running list per job plus a General list, one-tap add, bot **suggestions** with Add / Dismiss buttons, and one-tap **Save as skill** on completed items.
- **Recurring tasks**: daily/weekly/monthly/yearly library with markdown instructions, **Run now**, **Schedule**, and **Save as skill**.
- **Skills Library**: save how a task is done (trigger phrases, goal, inputs, markdown rules, expected output, approved example, tools, related jobs, version history) so any bot can repeat it from a short phrase, with **Approve**, **Run**, and owner-only JSON export/import.
- **Dashboard**: active jobs at a glance, overdue and today's to-dos, recent bot run results, pending suggestions.

Stack: Node 22, Express, and built-in SQLite (`node:sqlite`). No build step, one runtime dependency, one data file.

## Seed data (public repo safety)

Because this repository is public, **no real business data or secrets are committed**.

- On first boot (empty database), the server loads `seed.local.json` if present, otherwise falls back to the committed `seed.sample.json` (which contains obviously fake example data).
- `seed.local.json` is gitignored. Keep real job values, contacts, and skills in the database (or in a local `seed.local.json` that is never committed).
- Use the Skills Library **Export JSON / Import JSON** buttons (owner session only) to back up or migrate skills.

## Run locally

Needs Node 22.13 or newer.

```bash
cd command-center
npm install
cp .env.example .env     # then edit OWNER_PASSWORD and API_TOKENS
npm start                # http://localhost:3000
```

Load sample to-dos, contacts, and bot runs (optional, for a look around):

```bash
BASE_URL=http://localhost:3000 API_TOKEN=<one of your tokens> npm run demo
```

Run the API tests:

```bash
npm test
```

## Configuration (environment variables)

| Variable | Required | Purpose |
| --- | --- | --- |
| `OWNER_PASSWORD` | yes | The password for the web UI. Change it by editing this value and restarting. |
| `API_TOKENS` | yes, for bots | Bearer tokens for the API. Comma-separated `name:token` pairs, e.g. `hermes:abc...,scout:def...`. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `BOT_WEBHOOK_URL` | for Run now | URL that receives task Run, skill Run, and schedule-change POSTs. Without it, requests are recorded as `not_configured`. |
| `BOT_WEBHOOK_SECRET` | recommended | Sent in a header on every webhook call, and used to HMAC-sign the body. |
| `BOT_WEBHOOK_SECRET_HEADER` | no | Header name for the secret. Default `X-TWX-Secret`. |
| `SESSION_SECRET` | no | Signs login cookies. Defaults to a key derived from the password. |
| `PUBLIC_BASE_URL` | no | Public URL used in the callback link sent to bots. Auto-detected if unset. |
| `DATA_DIR` | hosting | Folder for the SQLite database (`twx.db`). Must be on persistent storage. Default `./data`. |
| `PORT` | no | Default `3000`. |

## Deploy (public HTTPS)

GitHub Pages is static-only, so host the Command Center on a Node/Docker host with a **persistent disk** for SQLite.

### Render (Blueprint)

`render.yaml` at the repository root is preconfigured with `rootDir: command-center`, a 1 GB persistent disk at `/data`, and `/healthz` health checks.

1. In Render, choose **New > Blueprint** and connect this GitHub repo.
2. When prompted, set `OWNER_PASSWORD`, `API_TOKENS`, and optionally `BOT_WEBHOOK_URL` and `BOT_WEBHOOK_SECRET`.
3. Deploy. Render provides an `https://….onrender.com` URL.
4. Update `COMMAND_CENTER_URL` near the top of the root `index.html` to point to your live Render URL.

### Docker

```bash
cd command-center
docker build -t twx-command-center .
docker run -d -p 3000:3000 -v twx_data:/data \
  -e OWNER_PASSWORD=... -e API_TOKENS=hermes:... \
  twx-command-center
```

## API

Full reference: **`/api/docs`** on the running app (no login needed), or [`API.md`](API.md).
