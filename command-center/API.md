# TWX Command Center API

REST/JSON API for jobs, contacts, to-dos, bot suggestions, recurring tasks, the Skills Library, and run requests. Bots should **read everything with one call** (`GET /api/snapshot`) and **write with the endpoints below**.

- Base URL: the same host that serves the app, for example `https://twx-command-center.onrender.com/api`
- Time zone: all "today" and due-date logic uses **America/Chicago**. Dates are `YYYY-MM-DD`. Timestamps are ISO-8601 UTC.
- Format: JSON in, JSON out. Send `Content-Type: application/json` on POST, PUT and PATCH.
- This page is served at `/api/docs` (HTML) and `/api/docs.md` (raw markdown). It does not require auth.

## Authentication

Send a bearer token on every request:

```
Authorization: Bearer <token>
```

Tokens are configured on the server with the `API_TOKENS` environment variable (comma-separated, one per bot). Use `name:token` so the bot's name is recorded as the author of anything it creates (for example `hermes:LONG_RANDOM_STRING,scout:ANOTHER_LONG_RANDOM_STRING`). Tokens must not contain `:` or `,`.

The signed-in owner's browser session also works for the API, which is what the web app uses. Owner-only backup endpoints (`GET /api/skills/export`, `POST /api/skills/import`) require an owner session and return `403` for bot tokens.

Errors look like `{"error": "message", "details": ["field problems"]}` with a normal HTTP status: `400` validation, `401` auth, `403` forbidden, `404` not found, `409` conflict.

```bash
export TWX=https://your-host
export TOKEN=your-token
curl -s -H "Authorization: Bearer $TOKEN" $TWX/api/snapshot | head
```

## For bots

How a bot should use the Skills Library when the owner asks for a task by a short word or phrase:

1. **Look up a skill by phrase first**:
   ```bash
   curl -s -H "Authorization: Bearer $TOKEN" \
     "$TWX/api/skills/match?q=$(python3 -c 'import urllib.parse; print(urllib.parse.quote("file hotel receipts"))')"
   ```
   - Check `match` and `match_type` (`"exact"` or `"fuzzy"`). Prefer skills with `status: "approved"`.
   - If a match is found, fetch or read its `rules` (markdown), `inputs`, `tools`, and `expected_output`, and follow those instructions step by step.
2. **Follow the rules and report results**:
   - When triggered via webhook (`event: "skill_run_requested"`), report progress and the final summary back to `callback.url` (`PATCH /api/runs/{run_id}`).
3. **Propose a new draft skill after an approved task**:
   - After you finish a new kind of task and the owner says they liked the result, save *how* you did it as a **draft** skill so any bot can repeat it next time:
   ```bash
   curl -s -X POST $TWX/api/skills -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{
     "name": "File Weekly Crew Hotel Receipts",
     "trigger_phrases": ["file hotel receipts", "crew hotel receipts"],
     "goal": "Collect crew hotel folios from email and file them in Dropbox.",
     "inputs": "Job number, date range (defaults to last 7 days).",
     "rules": "1. Search Outlook for hotel folios...\n2. Rename as YYYY-MM-DD Hotel - <name>.pdf...",
     "expected_output": "PDFs filed in Dropbox plus a short markdown summary.",
     "example_result": "Filed 4 receipts to EX1001 / Accounting / Travel Receipts.",
     "tools": ["Outlook", "Dropbox"],
     "jobs": ["EX1001"],
     "status": "draft"
   }'
   ```
   - The owner reviews the draft in the Skills tab and taps **Approve** (or edits it, which automatically saves version history).

## Referring to jobs

Anywhere a job is accepted you can pass **either its number** (`"EX1001"`, case-insensitive) **or its numeric id**. Fields are named `job` or `job_id` (both accepted on input; output always includes `job_id`, `job_number`, `job_name`). Use `null`, `""` or `"general"` for the General list.

## Snapshot (read everything)

### `GET /api/snapshot`

One document with everything current:

| Key | Contents |
| --- | --- |
| `generated_at`, `timezone`, `today` | Time context. `today` is the America/Chicago date. |
| `summary` | Counts: `active_jobs`, `open_todos`, `overdue_todos`, `due_today`, `pending_suggestions`, `contacts`, `recurring_tasks`, `skills`, `approved_skills`, `draft_skills`. |
| `jobs` | All jobs with `open_todos`, `overdue_todos`, `pending_suggestions`, `contact_count`. |
| `contacts` | All contacts with `jobs` (id, number, name), `job_ids`, `job_numbers`. |
| `todos` | All open to-dos plus those completed in the last 30 days (`?include_done=all` returns every completed one). |
| `suggestions` | Pending suggestions only. |
| `recurring_tasks` | All tasks with `schedule` and `last_run`. |
| `skills` | All skills with `trigger_phrases`, `tools`, `jobs`, `status`, `version`, and `last_run`. |
| `runs` | The 50 most recent run, skill run, and schedule requests. |

## Skills Library

Reusable playbooks that teach any bot how to repeat a task from a trigger phrase. Skills are stored in the SQLite database (never committed to git). Every edit preserves the previous version in version history with a timestamp.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/skills` | Filters: `?status=draft\|approved`, `?job=EX1001`, `?tool=Dropbox`, `?q=search`. |
| GET | `/api/skills/match?q=phrase` | Best match by trigger phrase (exact first, then fuzzy). Optional `?status=approved`. Returns `{query, match, matched_phrase, match_type, score, candidates}`. |
| GET | `/api/skills/{slug}` | Single skill (by slug or numeric id) including `versions` history (newest first). |
| POST | `/api/skills` | Create a skill. `name` required; `slug` auto-generated if omitted. `taught_by` defaults to caller. `status` defaults to `"draft"`. |
| PUT | `/api/skills/{slug}` | Update a skill and record the previous state as a new version in `versions`. (`PATCH` also supported.) |
| POST | `/api/skills/{slug}/approve` | Mark a draft skill as `"approved"` (records a version snapshot). |
| POST | `/api/skills/{slug}/run` | POSTs the skill (`slug`, `trigger`, `rules`, etc.) to `BOT_WEBHOOK_URL` and records a run. Optional body: `{"requested_by": "...", "trigger": "...", "inputs": "..."}`. |
| DELETE | `/api/skills/{slug}` | Delete a skill and its version history. |
| GET | `/api/skills/export` | **Owner session only.** Export all skills + version history as JSON backup. |
| POST | `/api/skills/import` | **Owner session only.** Import skills from JSON (`{"skills": [...]}` or array). Upserts by slug. |

Skill fields:

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Required. Human-readable title. |
| `slug` | string | Unique URL/API key, e.g. `file-crew-hotel-receipts`. Auto-generated from `name` if omitted. |
| `trigger_phrases` | array of strings | Words or phrases that invoke this skill (also accepts comma/newline string). |
| `goal` | string | Goal / when to use this skill. |
| `inputs` | string | Inputs needed before running. |
| `rules` | string | Step-by-step rules/instructions (markdown). |
| `expected_output` | string | What the finished output should look like. |
| `example_result` | string | Example of an approved result (text, markdown, or link). |
| `tools` | array of strings | Systems involved, e.g. `["Procore", "Dropbox", "Outlook"]`. |
| `jobs` / `job_ids` | array | Optional related job numbers or ids. |
| `taught_by` | string | Which bot or person taught this skill. |
| `status` | string | `draft` or `approved`. |
| `version` | number | Auto-incremented on every edit. |
| `versions` | array | Returned by `GET /api/skills/{slug}`: previous snapshots with `version`, `snapshot`, `edited_by`, `created_at`. |

## Jobs

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/jobs` | Optional `?status=active,closeout`. |
| POST | `/api/jobs` | Create. `number` and `name` required. |
| GET | `/api/jobs/{number-or-id}` | |
| PATCH | `/api/jobs/{number-or-id}` | Send only the fields to change. |
| DELETE | `/api/jobs/{number-or-id}` | Also deletes that job's to-dos and suggestions. |
| GET | `/api/jobs/{ref}/todos` | Same filters as `/api/todos`. |
| POST | `/api/jobs/{ref}/todos` | Create a to-do on the job. |
| GET | `/api/jobs/{ref}/contacts` | Contacts tagged to the job. |

Job fields:

| Field | Type | Notes |
| --- | --- | --- |
| `number` | string | Unique, for example `EX1001`. |
| `name` | string | |
| `gc` | string | GC / customer. |
| `location` | string | |
| `status` | string | `active`, `closeout`, `upcoming`, `done`. |
| `contract_value` | number or null | Dollars. |
| `percent_complete` | number | 0 to 100. |
| `key_dates` | array | `[{"label": "Substantial completion", "date": "2027-03-15"}]`. Replaces the whole list. |
| `notes` | string | Markdown allowed. |
| `dropbox_path` | string | Dropbox folder path. |
| `procore_url` | string | Procore project URL. |

```bash
curl -s -X PATCH $TWX/api/jobs/EX1001 -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"percent_complete": 58, "dropbox_path": "/Company/Jobs/EX1001 Sample Business Park"}'
```

## Contacts

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/contacts` | Filters: `?q=` (searches name, company, role, email, phone, notes), `?job=EX1001`, `?company=`. |
| POST | `/api/contacts` | Create one. |
| POST | `/api/contacts/import` | **Bulk import** (below). |
| GET | `/api/contacts/{id}` | |
| PATCH | `/api/contacts/{id}` | Job tagging: `jobs` (replace the set), `add_jobs`, `remove_jobs`. |
| DELETE | `/api/contacts/{id}` | |

Contact fields: `name` (required), `company`, `role`, `email`, `phone`, `notes`, and `jobs` (array of job numbers or ids; `job_ids` also works).

### Bulk import

`POST /api/contacts/import`

```json
{
  "on_duplicate": "merge",
  "contacts": [
    {"name": "Alex Sample", "company": "Acme Construction", "role": "Project Manager",
     "email": "alex@example.com", "phone": "555-0100", "jobs": ["EX1001", "EX1002"],
     "notes": "Prefers text."},
    {"name": "Taylor Demo", "company": "Example Builders", "jobs": ["EX1003"]}
  ]
}
```

A bare JSON array of contacts is also accepted. Up to 2000 per request.

`on_duplicate` controls matching (by email, or by name plus company when there is no email):

- `merge` (default): fill in blank fields, add new job tags, append new notes. Never overwrites existing values.
- `skip`: leave the existing contact alone.
- `create`: always create a new contact.

## To-dos

`job` is empty or `"general"` for the General list.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/todos` | Filters below. Default is open items only. |
| POST | `/api/todos` | Create one, or many with `{"items": [...]}` or a JSON array. |
| GET | `/api/todos/{id}` | |
| PATCH | `/api/todos/{id}` | Set `"done": true` to complete. Move with `job`. |
| DELETE | `/api/todos/{id}` | |

Filters for `GET /api/todos`: `job` (number, id or `general`), `status` (`open` default, `done`, `all`), `due` (`today` or `overdue`), `due_before` (YYYY-MM-DD), `priority`, `assignee`, `q`, `limit`.

To-do fields: `title` (required), `notes`, `due_date` (YYYY-MM-DD or null), `priority` (`low`, `normal`, `high`), `done` (boolean), `assignee`, plus `job`/`job_id`. Responses include `created_by`, `done_at`, `job_number`, `job_name`.

## Suggestions (bots propose, owner accepts)

Suggested items appear on each job (and in the General list) with **Add** and **Dismiss** buttons. Accepting creates a real to-do. Posting the same pending title for the same job twice returns the existing suggestion with `"duplicate": true`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/suggestions` | `?status=pending` (default), `accepted`, `dismissed`, `all`; `?job=`. |
| POST | `/api/suggestions` | Create one, or many with `{"items": [...]}` or a JSON array. |
| GET | `/api/suggestions/{id}` | |
| POST | `/api/suggestions/{id}/accept` | Creates the to-do. Optional body overrides `title`, `notes`, `due_date`, `priority`, `assignee`. Returns `{suggestion, todo}`. |
| POST | `/api/suggestions/{id}/dismiss` | |
| DELETE | `/api/suggestions/{id}` | |

## Recurring tasks

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/recurring-tasks` | `?frequency=weekly`, `?job=`. |
| POST | `/api/recurring-tasks` | Create. `title` and `frequency` required. |
| GET | `/api/recurring-tasks/{id}` | |
| PATCH | `/api/recurring-tasks/{id}` | Including `schedule` (object or null) triggers a schedule webhook if it changed. |
| DELETE | `/api/recurring-tasks/{id}` | |
| PUT | `/api/recurring-tasks/{id}/schedule` | Set the schedule (body below). Sends a `schedule_changed` webhook. |
| DELETE | `/api/recurring-tasks/{id}/schedule` | Clear the schedule. Sends a `schedule_changed` webhook with `schedule: null`. |
| POST | `/api/recurring-tasks/{id}/run` | "Run now". Sends a `run_requested` webhook and returns the run. Optional body: `{"requested_by": "..."}`. |
| GET | `/api/recurring-tasks/{id}/runs` | Run history for the task. |

### Schedule object

```json
{"frequency": "weekly", "days": ["fri"], "time": "15:00"}
```

| Field | Used when | Notes |
| --- | --- | --- |
| `frequency` | always | `daily`, `weekly`, `monthly`, `yearly`. |
| `days` | daily, weekly | Any of `sun mon tue wed thu fri sat`. |
| `day_of_month` | monthly, yearly | 1 to 31, or `"last"` (monthly only). |
| `month` | yearly | 1 to 12. |
| `time` | always | `HH:MM`, 24-hour, Central time. Default `08:00`. |

## Outgoing webhook (how a bot picks up work)

"Run now", Skill "Run", and every schedule change `POST` JSON to `BOT_WEBHOOK_URL`. If `BOT_WEBHOOK_SECRET` is set, the request carries it in a header (default `X-TWX-Secret`, configurable with `BOT_WEBHOOK_SECRET_HEADER`) and also an HMAC: `X-TWX-Signature: sha256=<hex of HMAC-SHA256(secret, raw body)>`.

Task run payload (`event: "run_requested"` or `"schedule_changed"`):

```json
{
  "event": "run_requested",
  "run_id": 17,
  "task_id": 2,
  "title": "Weekly: refresh job progress snapshots",
  "frequency": "weekly",
  "instructions": "1. Pull the latest cost and progress report...",
  "job": {"id": 1, "number": "EX1001", "name": "Sample Business Park (Example)"},
  "requested_by": "owner",
  "schedule": {"frequency": "weekly", "days": ["fri"], "time": "15:00", "timezone": "America/Chicago", "cron": "0 15 * * 5", "description": "Weekly on Friday at 3:00 PM CT"},
  "requested_at": "2026-12-07T20:00:00.000Z",
  "callback": {"method": "PATCH", "url": "https://your-host/api/runs/17", "body": {"status": "running | succeeded | failed", "result": "..."}}
}
```

Skill run payload (`event: "skill_run_requested"`):

```json
{
  "event": "skill_run_requested",
  "run_id": 18,
  "skill_id": 1,
  "slug": "file-crew-hotel-receipts",
  "name": "File Weekly Crew Hotel Receipts",
  "trigger": "file hotel receipts",
  "trigger_phrases": ["file hotel receipts", "crew hotel receipts"],
  "goal": "Collect crew hotel folios from email and file them in Dropbox.",
  "inputs": "Job number, date range (defaults to last 7 days).",
  "rules": "1. Search Outlook...",
  "expected_output": "PDFs filed in Dropbox plus a short markdown summary.",
  "tools": ["Outlook", "Dropbox"],
  "jobs": [{"id": 1, "number": "EX1001", "name": "Sample Business Park (Example)"}],
  "status": "approved",
  "version": 1,
  "requested_by": "owner",
  "requested_at": "2026-12-07T20:05:00.000Z",
  "callback": {"method": "PATCH", "url": "https://your-host/api/runs/18", "body": {"status": "running | succeeded | failed", "result": "..."}}
}
```

Respond with any `2xx` to acknowledge. Anything else (or a timeout after 10 seconds) marks the run `delivery_failed`, and the UI offers **Resend**.

## Runs (status and results)

Every run request, skill run, and schedule change is recorded. Statuses: `queued`, `sent`, `running`, `succeeded`, `failed`, `cancelled`, plus server-set `delivery_failed` and `not_configured`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/runs` | `?status=`, `?task_id=`, `?kind=run\|schedule\|skill`, `?limit=`. |
| GET | `/api/runs/{id}` | Includes the `payload` that was sent. |
| PATCH | `/api/runs/{id}` | **Bots call this** to report progress: `{"status": "succeeded", "result": "Filed 4 receipts..."}`. `result` may be markdown. |
| POST | `/api/runs/{id}/resend` | Re-send the stored webhook payload. |
| DELETE | `/api/runs/{id}` | |

## Other

- `GET /api/me` returns the authenticated actor, time zone and today's date.
- `GET /api/health` returns `{"ok": true}` and needs no auth.
