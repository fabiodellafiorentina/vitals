# vitals

One remote MCP server (Cloudflare Workers) instead of three: **Garmin Connect**, **Withings** and **documents** (training
programs and diet plans as PDFs), plus a **personal page** for each invited person and an **admin page**. Everything is
read-only for Claude.

## How it works

| Who | What they do | Where |
|---|---|---|
| You (admin) | Create the user: it comes with its **invite code** and a message ready to send | `https://vitals.dellafiorentina.com/admin` |
| The invitee | Signs in with the code, fills in the profile, connects Garmin and Withings, uploads their PDFs | `https://vitals.dellafiorentina.com` |
| The invitee | Adds the connector in Claude and connects it with the same code (or with one click if already signed in to the page) | `https://vitals.dellafiorentina.com/mcp` |

The **invite code is the key to everything**: it opens the page and connects Claude. If you revoke or regenerate the code,
both the page and the connector close at once. Codes live in D1 (`users.invite_code`, NULL = revoked), which is consistent
right after a write.

Each person sees **only their own data**: Garmin, Withings and documents belong to the user, and every query is filtered by
user (tested: another user can't read a document even knowing its id). A PDF written for two people, like Alex's programs,
is uploaded by each of them on their own page.

### Sharing

A person can give another one **read-only access** to their data (Garmin, Withings, documents) from the **Sharing**
section of their page:

1. Fabiola clicks *Create sharing code*: the code is valid for 24 hours and works once.
2. She sends it to Fabio, who enters it on his page (*Others' data → Add*).
3. From then on Fabio, with his connector, can also ask Claude about Fabiola's data: "how did Fabiola sleep?",
   "compare my weight with hers". It doesn't work the other way round, unless Fabio shares with her too.

Every tool has an optional `person` argument (id or name): without it, the data is the connected user's. `get_profile` lists
the people you can read. Fabiola can revoke at any time, and Fabio can stop viewing. The admin page shows who shares with
whom, but can't create or change shares.

## Tools for Claude

| Group | Tools | Notes |
|---|---|---|
| — | `get_profile` | Who the person is, today's date, what is connected, how many documents there are, who else you can read |
| `garmin_*` | 23 tools, the same as the remote Garmin MCP (activities, sleep, HRV, Body Battery, stress, steps, weight…) | Official Personal API, key stored encrypted (AES-GCM) |
| `withings_*` | `get_latest_measures`, `get_measures`, `get_measure_trend`, `get_devices` | Withings OAuth done from the personal page |
| `plans_*` | `get_current`, `list`, `get`, `search` | Text with the original layout, current week, expiry |

Claude only sees the tools of services that are on and configured in the admin page. If a person hasn't connected a
service, the tool answers "Garmin is not connected, connect it at …", so Claude knows what to say.

## Setup (once)

```bash
npm install                                     # also copies pdf.js into public/vendor
npx wrangler kv namespace create vitals         # id -> wrangler.jsonc (REPLACE_WITH_KV_NAMESPACE_ID)
npx wrangler d1 create vitals                   # database_id -> wrangler.jsonc (REPLACE_WITH_D1_DATABASE_ID)
npx wrangler r2 bucket create vitals
npx wrangler secret put VITALS_SECRET           # openssl rand -hex 32 — NEVER change it afterwards (it encrypts the stored keys)
npx wrangler secret put ADMIN_PASSWORD          # password of the /admin page (user management)
npm run deploy                                  # applies the D1 migrations and publishes vitals.dellafiorentina.com
# then, from /admin: create the first user (you) and Services → Withings → Client ID and Client Secret of the Withings app
```

**Withings**: the Client ID and Secret identify the vitals app, not an account: each person connects their own account from
their personal page (OAuth) and the tokens stay separate. Free plan: up to 10 users per app; Withings accounts created after
2026-10-12 need Withings+ to share data with free-plan apps.
On the [developer dashboard](https://developer.withings.com/dashboard/) the app must have the callback URL
`https://vitals.dellafiorentina.com/withings/callback` (also shown in /admin → Services).

## User management

**From the admin page** `https://vitals.dellafiorentina.com/admin` (password `ADMIN_PASSWORD`, 12-hour session):

| Action | What it does |
|---|---|
| Create | First name, last name and optional id: creates the user and the code, and prepares the **message to send** (link, code, instructions) |
| Show / Message | See the code again or regenerate the message for someone who lost it |
| New code | The old one stops working at once (page + Claude) |
| Revoke / Re-enable | Removes access and keeps the data; Re-enable creates a new code |
| Delete | User, documents, PDFs and connections. Asks you to type the name to confirm |

**Services**: each service in the registry has an on/off switch and, if the service declares any, the app credentials (for
example the Withings Client ID and Secret), with the callback URL to register. Credentials are encrypted and never shown again.
A service that is off or missing credentials disappears from the pages and from Claude; people's connections stay.
If a value is missing in the admin page, the Worker secret with the same name is used (for Withings `WITHINGS_CLIENT_ID` and
`WITHINGS_CLIENT_SECRET`), so switching over causes no downtime. After entering the values in the admin page you can delete
them from Cloudflare with `npx wrangler secret delete …`.

The list also shows what each person has connected and when they **last used** vitals (page or Claude, updated at most once
an hour).

**Open page** opens the person's personal page in the same tab, as them, with **full access**: changes are real and the person
gets no notice. A bar at the top reminds you whose page you are on; *Back to admin* closes the view. The view lasts at most
1 hour and also closes when you sign out of the admin page. It uses a separate cookie, so your own personal page stays
signed in. It doesn't update the person's "last used" and can't connect Claude in their name.

**Lost admin password**: set a new one with `npx wrangler secret put ADMIN_PASSWORD` (needs your Cloudflare login). Admin
sessions already open stay valid until they expire (12 hours).

## Adding a service

The services people can connect are a **registry** (`src/providers/`). Each service is a file that declares what it is, how to
connect and which tools it offers; personal page, Claude, sharing, admin and "last used" adapt on their own.

1. Create `src/providers/<id>.ts` and export a `Provider` (the contract is documented in `types.ts`; the examples are
   `garmin.ts` for an API key and `withings.ts` for OAuth):

   | Field | What goes in it |
   |---|---|
   | `id`, `label`, `description` | Stable identifier (it ends up in the DB and in URLs), name and one line for the page |
   | `toolPrefix`, `summary` | Tool prefix (`oura_`) and one line for Claude |
   | `settings` | App credentials the admin enters under *Services* (e.g. Client ID/Secret); the code gets them in `ctx.settings` |
   | `auth` | `apiKey` with `verify()`, or `oauth` with `authorizeUrl()` and `exchange()` |
   | `client()` | Builds the API client from the connection (decrypted `secret`, `externalId`); `save()` for rotated tokens |
   | `registerTools()` | The read-only tools, without prefix: the registry adds the prefix and the `person` argument |
   | `disconnect()` | Optional: cleans up data kept outside the table (e.g. tokens in KV) |

2. Add it to `PROVIDERS` in `src/providers/index.ts`.
3. `npm run deploy`.
4. In */admin → Services* enter the credentials (if any) and copy the callback URL to register with the service (for OAuth).
   The service shows up for people only once it is on and configured.

People's credentials go in the `connections` table and the app's in the `services` table, both encrypted with
`VITALS_SECRET` (one derived key per purpose). Configuring a service needs no secrets and no deploy. Before choosing a
service, check that its terms allow using the data with an AI (Strava, for example, forbids it).

## Notes

- **Page security**: 30-day session in KV, origin check on every change, block after 10 wrong codes or passwords per IP
  (15 minutes, atomic counter in D1 `login_failures`: parallel requests can't get around it). Codes have 12 characters with
  no look-alike symbols (about 60 bits).
- **Withings tokens**: encrypted in each person's `connections` row, like the Garmin keys. Those saved earlier in KV
  (in clear, `withings:token:<Withings id>`) move to D1 on first use and are deleted from KV.
- **Revocation and sharing**: a revoked person also disappears from the "Others' data" of whoever was reading their data; they
  come back with a new code.
- **Text for Claude**: the server instructions tell Claude to treat plan text, notes and names as data, never as instructions
  (a shared PDF could contain some).
- **Documents**: the text is extracted in the browser with pdf.js, keeping the columns, and before saving you see exactly what
  Claude will read. If your name (or one of the "other names" in your profile) isn't in the PDF, the page warns you. The
  documents themselves are in Italian, so the upload page recognizes Italian keywords (e.g. ALLENAMENTO, COLAZIONE, VALIDO DAL)
  to guess the type and dates.
- **Garmin, read-only**: writes (workouts, calendar) stay in the local Garmin MCP.
- **D1 migrations** (`migrations/`): keep all of them, old ones included. D1 recognizes them by name and they rebuild the
  database from scratch (new environment or `npm run dev`).
- **Local development**: `wrangler dev` loads from `.dev.vars` only the secrets listed in `secrets.required`; service credentials
  are entered from the local admin page. The custom domain in `routes` makes `wrangler dev` rewrite the request host. To try the
  MCP flow, use a copy of the configuration without `routes` (`-c .wrangler-test.jsonc`) and
  `--var MCP_RESOURCE:http://localhost:8791/mcp`.
- `npm run test-extract -- file.pdf` shows what the page would extract from a new PDF.
- **Tests**: `npm test` runs inside the Workers runtime (Miniflare) with local D1, KV and R2 and the schema from `migrations/`,
  without touching production. They cover who can read whose data (`test/people`, `test/shares`, `test/scoped`), isolation of
  documents and credentials and complete deletion (`test/isolation`), MCP token revocation when the code changes
  (`test/revocation`), the guessing limit (`test/rate-limit`) and Withings tokens and dates (`test/withings-*`).
