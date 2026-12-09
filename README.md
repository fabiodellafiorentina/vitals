# vitals

**A remote MCP server that gives Claude governed, read-only access to personal health data:** Garmin Connect, Withings
and uploaded documents (training programs, diet plans). Multi-user, invite-only, deployed on Cloudflare Workers and
used daily from Claude.

## Why it exists

I wanted Claude to answer questions about training, sleep, weight and diet across three sources, for more than one
person, without giving an AI write access to anyone's accounts. I started with three separate MCP servers and
consolidated them into one, built around a simple rule:

> **The AI can read, never write, and only what the person has allowed.**

Typical questions it answers: *"How did I sleep this week compared to last?"*, *"Is my HRV recovering after Sunday's
long run?"*, *"What's on today's training plan, and does it fit my Body Battery?"*

## Architecture

```mermaid
flowchart LR
    C[Claude] -->|MCP over OAuth| W[vitals<br/>Cloudflare Worker]
    P[Personal page] --> W
    A[Admin page] --> W
    W --> R[Provider registry]
    R --> G[Garmin API]
    R --> WI[Withings API]
    R --> D[Documents<br/>text in R2]
    W --> DB[(D1<br/>users · connections · shares<br/>encrypted credentials)]
    W --> KV[(KV<br/>sessions · MCP grants)]
```

**Stack:** TypeScript · Cloudflare Workers, D1, KV, R2 · MCP SDK · `@cloudflare/workers-oauth-provider` · Hono · Zod ·
pdf.js · Vitest on the Workers runtime (Miniflare).

## Design decisions

| Decision | Why |
|---|---|
| **Read-only for Claude** | Writes to people's accounts (workouts, calendar) stay in a local MCP I run myself. A remote agent with write access is a governance problem, not a feature. |
| **One invite code opens everything** | The personal page and the Claude connector share one credential. Revoke or regenerate it and both close at once, MCP tokens included: one switch, no orphaned access. |
| **Per-user isolation, proven by tests** | Every query is scoped to the user. Automated tests show one user can't read another's documents or credentials, even knowing the id. |
| **Sharing is explicit, one-way and revocable** | Reading someone else's data needs a single-use, 24-hour code *they* create. They can revoke it at any time; it never works the other way round. |
| **Untrusted content stays data** | Documents can be written by third parties (a coach, a nutritionist). The server instructs Claude to treat their text as data, never as instructions. |
| **What Claude reads is what you see** | PDF text is extracted in the browser, keeping the layout, and shown before saving: nothing hidden ends up in the model's context. |
| **Credentials encrypted at rest** | API keys and OAuth tokens are encrypted with AES-GCM (one derived key per purpose) and never shown again after entry. |
| **Services as plug-ins** | A provider registry: one file declares auth, settings and tools; pages, sharing, admin and Claude adapt on their own. |
| **Admin can operate, not snoop silently** | The admin page shows who shares with whom but can't create or change shares, and impersonation is time-boxed (1 hour) with a visible banner. |

## How it works

| Who | What they do | Where |
|---|---|---|
| Admin | Creates a user: it comes with an **invite code** and a message ready to send | `/admin` |
| Invitee | Signs in with the code, fills in the profile, connects Garmin and Withings, uploads PDFs | `/` |
| Invitee | Adds the connector in Claude and connects it with the same code (or one click if already signed in) | `/mcp` |

Invite codes live in D1 (`users.invite_code`, `NULL` = revoked), so revocation is consistent right after the write.
A document written for two people is uploaded by each of them on their own page: nothing is shared implicitly.

### Sharing

A person can give someone else **read-only** access to their data from the **Sharing** section of their page:

1. Alice clicks *Create sharing code*: valid for 24 hours, single use.
2. She sends it to Bob, who enters it on his page (*Others' data → Add*).
3. Bob can now ask Claude about Alice's data ("how did Alice sleep?", "compare my weight with hers"). Not the other way
   round, unless Alice also adds a code from Bob.

Every tool takes an optional `person` argument (id or name); without it, the data is the connected user's. `get_profile`
lists the people you can read. Alice can revoke at any time, and Bob can stop viewing. A revoked user also disappears
from everyone else's "Others' data".

## Tools for Claude

| Group | Tools | Notes |
|---|---|---|
| — | `get_profile` | Who the person is, today's date, what is connected, document count, who else they can read |
| `garmin_*` | 23 tools: activities, sleep, HRV, Body Battery, stress, steps, weight… | Official Personal API; key stored encrypted |
| `withings_*` | `get_latest_measures`, `get_measures`, `get_measure_trend`, `get_devices` | Withings OAuth from the personal page |
| `plans_*` | `get_current`, `list`, `get`, `search` | Text with the original layout, current week, expiry |

Claude only sees the tools of services that are enabled and configured. If a person hasn't connected a service, the
tool answers *"Garmin is not connected, connect it at …"*, so Claude knows what to tell them.

## Adding a service

Services are a **registry** (`src/providers/`). Each service is one file that declares what it is, how to connect
and which tools it offers.

1. Create `src/providers/<id>.ts` exporting a `Provider` (contract in `types.ts`; examples: `garmin.ts` for an API key,
   `withings.ts` for OAuth):

   | Field | What goes in it |
   |---|---|
   | `id`, `label`, `description` | Stable identifier (used in the DB and URLs), name, one line for the page |
   | `toolPrefix`, `summary` | Tool prefix (e.g. `oura_`) and one line for Claude |
   | `settings` | App credentials the admin enters under *Services*; available in `ctx.settings` |
   | `auth` | `apiKey` with `verify()`, or `oauth` with `authorizeUrl()` and `exchange()` |
   | `client()` | Builds the API client from the connection; `save()` for rotated tokens |
   | `registerTools()` | Read-only tools without prefix: the registry adds the prefix and the `person` argument |
   | `disconnect()` | Optional cleanup of data kept outside the table |

2. Add it to `PROVIDERS` in `src/providers/index.ts`.
3. `npm run deploy`.
4. In */admin → Services*, enter credentials (if any) and register the callback URL shown there (for OAuth).

People's credentials live in `connections`, the app's in `services`, both encrypted with `VITALS_SECRET`. Configuring a
service needs no secrets and no deploy. Before adding one, check that its terms allow using the data with an AI
(Strava, for example, forbids it).

## Security notes

- **Sessions:** 30 days in KV, origin check on every state-changing request.
- **Brute force:** block after 10 wrong codes or passwords per IP for 15 minutes, with an atomic counter in D1 so
  parallel requests can't get around it.
- **Codes:** 12 characters without look-alike symbols (about 60 bits).
- **Token migration:** legacy Withings tokens stored in clear in KV are moved, encrypted, to D1 on first use and deleted
  from KV.
- **Deletion is complete:** deleting a user removes documents, PDFs and connections (covered by tests).

## Tests

`npm test` runs inside the Workers runtime (Miniflare) with local D1, KV and R2 and the schema from `migrations/`, without
touching production.

| Suite | What it proves |
|---|---|
| `test/people`, `test/shares`, `test/scoped` | Who can read whose data, and nothing more |
| `test/isolation` | Documents and credentials are isolated per user; deletion is complete |
| `test/revocation` | Changing an invite code revokes MCP tokens immediately |
| `test/rate-limit` | The guessing limit holds under parallel requests |
| `test/withings-*` | Token handling and date logic for Withings |

`npm run test-extract -- file.pdf` shows what the page would extract from a new PDF.

---

## Running it yourself

### Setup (once)

```bash
npm install                                     # also copies pdf.js into public/vendor
npx wrangler kv namespace create vitals         # id -> wrangler.jsonc (REPLACE_WITH_KV_NAMESPACE_ID)
npx wrangler d1 create vitals                   # database_id -> wrangler.jsonc (REPLACE_WITH_D1_DATABASE_ID)
npx wrangler r2 bucket create vitals
npx wrangler secret put VITALS_SECRET           # openssl rand -hex 32 — NEVER change it afterwards (it encrypts stored keys)
npx wrangler secret put ADMIN_PASSWORD          # password of the /admin page
npm run deploy                                  # applies D1 migrations and publishes the Worker
# then, from /admin: create the first user (you), and under Services → Withings enter the app's Client ID and Secret
```

Set your own domain in `routes` in `wrangler.jsonc`.

**Withings:** the Client ID and Secret identify the vitals app, not an account. Each person connects their own account
via OAuth from their page, and tokens stay separate. Free plan: up to 10 users per app; Withings accounts created after
2026-10-12 need Withings+ to share data with free-plan apps. On the
[developer dashboard](https://developer.withings.com/dashboard/), register the callback URL `https://<your-domain>/withings/callback`
(also shown in */admin → Services*).

### User management

From `/admin` (password `ADMIN_PASSWORD`, 12-hour session):

| Action | What it does |
|---|---|
| Create | First name, last name, optional id: creates the user and code and prepares the **message to send** |
| Show / Message | See the code again or regenerate the message |
| New code | The old one stops working at once (page + Claude) |
| Revoke / Re-enable | Removes access but keeps the data; re-enabling creates a new code |
| Delete | User, documents, PDFs and connections. Requires typing the name to confirm |

**Services:** each service has an on/off switch and, if it declares any, app credentials, encrypted and never shown again.
A service that is off or unconfigured disappears from the pages and from Claude; people's connections are kept. If a
value is missing in the admin page, the Worker secret with the same name is used (e.g. `WITHINGS_CLIENT_ID`,
`WITHINGS_CLIENT_SECRET`), so switching over causes no downtime; afterwards you can remove them with
`npx wrangler secret delete …`.

The list also shows what each person has connected and when they **last used** vitals (updated at most once an hour).

**Open page** opens a person's page as them, with full access: changes are real and they get no notice. A banner shows
whose page you are on; the view lasts at most 1 hour, closes when you sign out of admin, uses a separate cookie, doesn't
update "last used" and can't connect Claude in their name.

**Lost admin password:** `npx wrangler secret put ADMIN_PASSWORD` (needs your Cloudflare login). Open admin sessions stay
valid until they expire.

### Development notes

- **D1 migrations** (`migrations/`): keep all of them. D1 tracks them by name and they rebuild the database from scratch.
- **Local development:** `wrangler dev` loads from `.dev.vars` only the secrets in `secrets.required` (see
  `.dev.vars.example`); service credentials are entered from the local admin page.
- **Testing the MCP flow locally:** the custom domain in `routes` makes `wrangler dev` rewrite the request host. Use a copy
  of the config without `routes` (`-c .wrangler-test.jsonc`) and `--var MCP_RESOURCE:http://localhost:8791/mcp`.
- **Documents are Italian:** the upload page recognizes Italian keywords (e.g. ALLENAMENTO, COLAZIONE, VALIDO DAL) to guess
  type and dates, and warns if your name (or one of your profile's "other names") isn't in the PDF.
- **Garmin writes** (workouts, calendar) are intentionally not here: they stay in the local Garmin MCP.
