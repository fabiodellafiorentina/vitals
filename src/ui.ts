import { sanitizeText as esc } from "./workers-oauth-utils";
import { prettyCode } from "./codes";
import type { ConnectionInfo } from "./connections";
import type { Provider } from "./providers";
import type { PersonRef } from "./shares";
import { fullName, type User } from "./users";

const STYLE = `
*{box-sizing:border-box}
:root{--bg:#f6f5f4;--card:#fff;--ink:#1c1917;--muted:#78716c;--line:#e7e5e4;--accent:#be123c;--accent-soft:#fff1f2;
--ok:#15803d;--ok-soft:#dcfce7;--bad:#b91c1c;--bad-soft:#fef2f2;--warn:#a16207;--warn-soft:#fefce8}
body{font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);margin:0;font-size:15px}
.center{display:grid;place-items:center;min-height:100vh;padding:24px}
.card{background:var(--card);border-radius:14px;padding:26px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.narrow{max-width:420px;width:100%}
.logo{display:flex;gap:10px;align-items:center;font-weight:700;font-size:19px;margin-bottom:14px}
.logo img{width:30px;height:30px;border-radius:8px}
h1{font-size:20px;margin:0 0 6px}h2{font-size:16px;margin:0 0 4px}
p{color:#57534e;font-size:14px;line-height:1.5;margin:0 0 18px}
label{display:block;font-size:13px;font-weight:600;margin:14px 0 6px}
input,textarea{width:100%;padding:9px 11px;border:1px solid #d6d3d1;border-radius:8px;font:inherit;background:#fff}
input.code{font-family:ui-monospace,Menlo,monospace;font-size:18px;letter-spacing:.06em;text-align:center}
button,.btn{display:inline-block;padding:10px 16px;border:0;border-radius:8px;background:var(--ink);color:#fff;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;white-space:nowrap}
button.full{width:100%;margin-top:20px}
.ghost{background:transparent!important;color:var(--ink)!important;border:1px solid #d6d3d1!important;font-weight:500!important;padding:6px 10px!important;font-size:13px!important}
.danger{background:transparent!important;color:var(--bad)!important;border:1px solid #fecaca!important;font-weight:500!important;padding:6px 10px!important;font-size:13px!important}
button:disabled{opacity:.5;cursor:default}
.err{background:var(--bad-soft);color:var(--bad);padding:10px 12px;border-radius:8px;font-size:14px;margin:12px 0}
.okmsg{background:var(--ok-soft);color:var(--ok);padding:10px 12px;border-radius:8px;font-size:14px;margin:12px 0}
.warnmsg{background:var(--warn-soft);color:var(--warn);padding:10px 12px;border-radius:8px;font-size:14px;margin:12px 0}
small,.muted{color:var(--muted);font-size:12px}
.or{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12px;margin:18px 0 0}
.or::before,.or::after{content:"";flex:1;height:1px;background:var(--line)}
`;

const DASH_STYLE = `
.wrap{max-width:1040px;margin:0 auto;padding:22px 18px 60px}
header{display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;gap:12px}
header .logo{margin:0}
header .who{display:flex;align-items:center;gap:12px;font-size:14px;color:var(--muted)}
.card{margin-bottom:16px}
.card>p{margin-bottom:6px}
.sub{color:var(--muted);font-size:13px;margin:0 0 16px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}
.grid .span{grid-column:1/-1}
.row{display:flex;gap:10px;align-items:center}
.row input{flex:1}
.copy{display:flex;gap:8px;align-items:center;background:#f5f5f4;border-radius:8px;padding:8px 8px 8px 12px;font-family:ui-monospace,Menlo,monospace;font-size:13px}
.copy span{flex:1;overflow:auto;white-space:nowrap}
.source{display:grid;grid-template-columns:150px 1fr;gap:18px;padding:16px 0;border-top:1px solid var(--line)}
.source:first-of-type{border-top:0;padding-top:4px}
.source h3{margin:0 0 4px;font-size:15px}
.status{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:#f5f5f4;color:var(--muted)}
.status.on{background:var(--ok-soft);color:var(--ok)}
.actions{display:flex;gap:10px;align-items:center;margin-top:16px;flex-wrap:wrap}
form.inline{display:inline}
#drop{border:2px dashed #d6d3d1;border-radius:12px;padding:26px;text-align:center;color:var(--muted);cursor:pointer;transition:.15s}
#drop.over,#drop:hover{border-color:var(--accent);background:var(--accent-soft);color:var(--ink)}
#drop strong{color:var(--ink)}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chips label{margin:0;font-weight:500;display:flex;gap:6px;align-items:center;border:1px solid #d6d3d1;border-radius:999px;padding:6px 12px;cursor:pointer}
.chips label:has(input:checked){border-color:var(--accent);background:var(--accent-soft)}
.chips input{width:auto}
#preview{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;line-height:1.35;height:380px;white-space:pre;overflow:auto}
.hint{font-size:12px;color:var(--muted);margin-top:6px}
table{width:100%;border-collapse:collapse;font-size:14px;margin-top:18px}
th{text-align:left;font-size:12px;color:var(--muted);font-weight:600;padding:8px;border-bottom:1px solid var(--line)}
td{padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
td.act{white-space:nowrap;text-align:right}
td.act>*{margin-left:4px}
.badge{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:#f5f5f4;color:var(--muted)}
.badge.now{background:var(--ok-soft);color:var(--ok)}.badge.next{background:var(--warn-soft);color:var(--warn)}
.type{font-size:12px;font-weight:600;color:var(--accent)}
.empty{color:var(--muted);text-align:center;padding:20px}
nav.tabs{display:flex;gap:6px;margin:-4px 0 16px;flex-wrap:wrap}
nav.tabs a{font-size:13px;color:var(--muted);text-decoration:none;padding:6px 10px;border-radius:8px}
nav.tabs a:hover{background:#fff;color:var(--ink)}
@media (max-width:720px){.grid{grid-template-columns:1fr}.source{grid-template-columns:1fr;gap:8px}td.hide{display:none}}
`;

const HEAD =
	'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>vitals</title>' +
	'<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/apple-touch-icon.png">';

const BASE_HEADERS = {
	"Content-Type": "text/html; charset=utf-8",
	"X-Frame-Options": "DENY",
	"Referrer-Policy": "same-origin",
	"Cache-Control": "no-store",
};

const LOGO = '<div class="logo"><img src="/favicon.svg" alt=""> vitals</div>';

function small(body: string, status = 200, headers: Record<string, string> = {}) {
	return new Response(`<!doctype html><html lang="it"><head>${HEAD}<style>${STYLE}</style></head><body><div class="center"><div class="card narrow">${LOGO}${body}</div></div></body></html>`, {
		status,
		headers: {
			...BASE_HEADERS,
			"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https:; frame-ancestors 'none'",
			...headers,
		},
	});
}

export function messagePage(title: string, text: string, status: number) {
	return small(`<h1>${esc(title)}</h1><p>${esc(text)}</p><a class="btn ghost" href="/">Vai alla tua pagina</a>`, status);
}

export function loginPage(opts: { error?: string }, status = 200) {
	return small(
		`<h1>Entra</h1>
<p>Usa il codice invito che hai ricevuto: è la tua chiave, sia per questa pagina sia per collegare Claude.</p>
${opts.error ? `<div class="err">${esc(opts.error)}</div>` : ""}
<form method="post" action="/login">
  <label for="code">Codice invito</label>
  <input id="code" name="code" class="code" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" placeholder="xxxx-xxxx-xxxx" required autofocus>
  <button class="full" type="submit">Entra</button>
</form>`,
		status,
	);
}

export function authorizePage(
	opts: { state: string; csrf: string; error?: string; signedInAs?: string },
	status: number,
	headers: Record<string, string>,
) {
	const hidden = `<input type="hidden" name="state" value="${esc(opts.state)}"><input type="hidden" name="csrf_token" value="${esc(opts.csrf)}">`;
	const asSession = opts.signedInAs
		? `<form method="post" action="/authorize">${hidden}<input type="hidden" name="use_session" value="1">
  <button class="full" type="submit">Collega come ${esc(opts.signedInAs)}</button></form>
<div class="or">oppure con un altro codice</div>`
		: "";
	return small(
		`<h1>Collega Claude</h1>
<p>Claude chiede accesso in sola lettura ai tuoi dati su vitals: Garmin, Withings e i tuoi documenti.</p>
${opts.error ? `<div class="err">${esc(opts.error)}</div>` : ""}
${asSession}
<form method="post" action="/authorize">${hidden}
  <label for="code">Codice invito</label>
  <input id="code" name="code" class="code" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" placeholder="xxxx-xxxx-xxxx" required ${opts.signedInAs ? "" : "autofocus"}>
  <button class="${opts.signedInAs ? "full ghost" : "full"}" type="submit">Collega</button>
</form>`,
		status,
		headers,
	);
}

// --- Personal page ---------------------------------------------------------------

const OK: Record<string, string> = {
	profile: "Profilo salvato.",
	share_code: "Codice di condivisione creato: mandalo alla persona.",
	share_code_cancelled: "Codice di condivisione annullato.",
	share_added: "Fatto: ora in Claude puoi chiedere anche dei suoi dati.",
	share_removed: "Condivisione chiusa.",
};
const ERR: Record<string, string> = {
	name_required: "Il nome è obbligatorio.",
	bad_date: "Data di nascita non valida.",
	bad_email: "Email non valida.",
	share_bad: "Codice di condivisione non valido o scaduto.",
	share_self: "Questo è il tuo codice: va dato a un'altra persona.",
	too_many: "Troppi tentativi: riprova tra 15 minuti.",
};

function input(name: string, label: string, value: string | null, attrs = "") {
	return `<div><label for="${name}">${label}</label><input id="${name}" name="${name}" value="${esc(value ?? "")}" ${attrs}></div>`;
}

/** Messages about a linked service: ?ok=<key>&p=<id> or ?err=<key>&p=<id>. */
const PROVIDER_OK: Record<string, (p: Provider) => string> = {
	connected: (p) => `${p.label} collegato: Claude vede i tuoi dati da subito.`,
	removed: (p) => `${p.label} scollegato.`,
};
const PROVIDER_ERR: Record<string, (p: Provider) => string> = {
	empty: (p) => `Incolla la chiave di ${p.label}.`,
	rejected: (p) => `${p.label} ha rifiutato la chiave: controlla che sia attiva e copiata per intero.`,
	denied: (p) => `${p.label} non ha autorizzato l'accesso.`,
	failed: (p) => `Collegamento a ${p.label} non riuscito. Riprova.`,
	unavailable: (p) => `${p.label} al momento non è disponibile.`,
};

/** One block per service in the registry: status + key form or OAuth button. */
function connectionsSection(services: Provider[], linked: ConnectionInfo[]): string {
	const since = (iso?: string) =>
		iso ? `<span class="status on">collegato dal ${esc(iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4))}</span>` : '<span class="status">non collegato</span>';
	if (!services.length) {
		return `<section class="card" id="collegamenti"><h2>Collegamenti</h2><p class="sub">Nessun servizio disponibile al momento.</p></section>`;
	}
	const blocks = services.map((p) => {
		const conn = linked.find((l) => l.provider === p.id);
		const remove = conn
			? `<form class="inline" method="post" action="/connect/${esc(p.id)}/remove"><button class="danger" type="submit">${p.auth.kind === "apiKey" ? "Rimuovi chiave" : "Scollega"}</button></form>`
			: "";
		let body: string;
		if (p.auth.kind === "apiKey") {
			const help = p.auth.help
				? ` Serve la tua <a href="${esc(p.auth.help.url)}" target="_blank" rel="noopener">${esc(p.auth.help.label)}</a>${p.auth.help.note ? ` (${esc(p.auth.help.note)})` : ""}.`
				: "";
			body = `<p class="muted">${esc(p.description)}${help}</p>
      <form method="post" action="/connect/${esc(p.id)}" class="row">
        <input name="apiKey" type="password" autocomplete="off" placeholder="${esc(conn ? "Incolla una nuova chiave per sostituirla" : p.auth.placeholder)}" required>
        <button type="submit">${conn ? "Sostituisci" : "Collega"}</button>
      </form>
      ${remove ? `<div class="actions">${remove}</div>` : ""}`;
		} else {
			body = `<p class="muted">${esc(p.description)} Ti mandiamo su ${esc(p.label)} per accedere e autorizzare.</p>
      <div class="actions"><a class="btn" href="/connect/${esc(p.id)}">${conn ? "Ricollega" : `Collega ${esc(p.label)}`}</a>${remove}</div>`;
		}
		return `<div class="source"><div><h3>${esc(p.label)}</h3>${since(conn?.connectedAt)}</div><div>${body}</div></div>`;
	}).join("\n");
	return `<section class="card" id="collegamenti">
  <h2>Collegamenti</h2>
  <p class="sub">Claude legge solo i servizi collegati qui, in sola lettura.</p>
  ${blocks}
</section>`;
}

type Sharing = { pending: { code: string; expiresAt: string } | null; viewers: PersonRef[]; owners: PersonRef[] };

function sharingSection(u: User, sh: Sharing): string {
	const date = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
	const time = (iso: string) => new Date(iso).toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
	const remove = (owner: string, viewer: string, label: string) =>
		`<form class="inline" method="post" action="/share/remove"><input type="hidden" name="owner" value="${esc(owner)}"><input type="hidden" name="viewer" value="${esc(viewer)}"><button class="danger" type="submit">${label}</button></form>`;
	const rows = (list: PersonRef[], action: (p: PersonRef) => string, empty: string) =>
		list.length
			? `<table><tbody>${list.map((p) => `<tr><td><strong>${esc(fullName(p))}</strong> <span class="muted">dal ${date(p.since)}</span></td><td class="act">${action(p)}</td></tr>`).join("")}</tbody></table>`
			: `<p class="muted" style="margin:8px 0 0">${empty}</p>`;
	const pending = sh.pending
		? `<div class="copy" style="margin-top:10px"><span id="shareCode">${esc(prettyCode(sh.pending.code))}</span><button class="ghost" type="button" data-copy="shareCode">Copia</button></div>
       <p class="muted" style="margin:8px 0 0">Valido fino al ${esc(time(sh.pending.expiresAt))}, una volta sola. Chi lo inserisce nella sua pagina potrà leggere da Claude i tuoi dati (Garmin, Withings, documenti), in sola lettura.</p>
       <form method="post" action="/share/code/cancel" class="actions"><button class="ghost" type="submit">Annulla codice</button></form>`
		: `<form method="post" action="/share/code" class="actions"><button type="submit">Genera codice di condivisione</button></form>`;
	return `<section class="card" id="condivisione">
  <h2>Condivisione</h2>
  <p class="sub">Puoi permettere a un'altra persona di vitals di leggere i tuoi dati da Claude, e viceversa. Sola lettura, revocabile quando vuoi.</p>
  <div class="source">
    <div><h3>I tuoi dati</h3><span class="status ${sh.viewers.length ? "on" : ""}">${sh.viewers.length ? `condivisi con ${sh.viewers.length}` : "non condivisi"}</span></div>
    <div>
      <p class="muted" style="margin:0">Chi può leggerli:</p>
      ${rows(sh.viewers, (p) => remove(u.id, p.id, "Revoca"), "Nessuno.")}
      ${pending}
    </div>
  </div>
  <div class="source">
    <div><h3>Dati di altri</h3><span class="status ${sh.owners.length ? "on" : ""}">${sh.owners.length ? `${sh.owners.length} ${sh.owners.length === 1 ? "persona" : "persone"}` : "nessuno"}</span></div>
    <div>
      <p class="muted" style="margin:0">Persone che hanno condiviso con te${sh.owners.length ? `: in Claude chiedi per esempio "com'ha dormito ${esc(sh.owners[0].firstName)}?"` : ""}.</p>
      ${rows(sh.owners, (p) => remove(p.id, u.id, "Smetti di vedere"), "Nessuno.")}
      <form method="post" action="/share/redeem" class="row" style="margin-top:12px">
        <input name="code" class="code" style="font-size:15px" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Codice ricevuto: xxxx-xxxx-xxxx" required>
        <button type="submit">Aggiungi</button>
      </form>
    </div>
  </div>
</section>`;
}

export function dashboardPage(opts: {
	user: User;
	asAdmin?: boolean;
	connections: ConnectionInfo[];
	/** Services available right now (enabled and configured), in registry order. */
	services: Provider[];
	flashProvider?: Provider;
	sharing: Sharing;
	mcpUrl: string;
	ok?: string;
	err?: string;
	config: { today: string; names: string[] };
}) {
	const u = opts.user;
	const fp = opts.flashProvider;
	const okText = opts.ok ? (fp && PROVIDER_OK[opts.ok] ? esc(PROVIDER_OK[opts.ok](fp)) : OK[opts.ok]) : undefined;
	const errText = opts.err ? (fp && PROVIDER_ERR[opts.err] ? esc(PROVIDER_ERR[opts.err](fp)) : ERR[opts.err]) : undefined;
	const flash = okText ? `<div class="okmsg">${okText}</div>` : errText ? `<div class="err">${errText}</div>` : "";
	// JSON inside <script type="application/json">: escape "<" so the data can't close the tag.
	const json = JSON.stringify(opts.config).replace(/</g, "\\u003c");

	const body = `<div class="wrap">
<header>
  ${LOGO}
  <div class="who">${esc(fullName(u))}<form class="inline" method="post" action="/logout"><button class="ghost" type="submit">${opts.asAdmin ? "Chiudi vista" : "Esci"}</button></form></div>
</header>
${opts.asAdmin ? `<div class="warnmsg" style="display:flex;justify-content:space-between;align-items:center;gap:12px"><span><strong>Vista amministratore</strong>: stai usando la pagina di ${esc(fullName(u))} come se fossi lei/lui. Le modifiche valgono davvero.</span><form class="inline" method="post" action="/logout"><button class="ghost" type="submit">Torna all'admin</button></form></div>` : ""}
<nav class="tabs"><a href="#claude">Claude</a><a href="#collegamenti">Collegamenti</a><a href="#documenti">Documenti</a><a href="#condivisione">Condivisione</a><a href="#profilo">Profilo</a></nav>
${flash}

<section class="card" id="claude">
  <h2>Collega Claude</h2>
  <p class="sub">In Claude: Impostazioni → Connettori → Aggiungi connettore personalizzato, incolla questo indirizzo e poi entra con il tuo codice invito (o "Collega come ${esc(u.firstName)}" se sei già entrato qui).</p>
  <div class="copy"><span id="mcpUrl">${esc(opts.mcpUrl)}</span><button class="ghost" type="button" data-copy="mcpUrl">Copia</button></div>
</section>

${connectionsSection(opts.services, opts.connections)}

<section class="card" id="documenti">
  <h2>Documenti</h2>
  <p class="sub">Programmi di allenamento e piani alimentari in PDF. Claude legge sempre quello in vigore oggi; i vecchi restano nello storico.</p>
  <div id="drop"><strong>Trascina qui il PDF</strong> oppure clicca per sceglierlo<input id="file" type="file" accept="application/pdf,.pdf" hidden></div>
  <div id="status"></div>
  <form id="form" hidden>
    <div class="grid">
      <div class="span">
        <label>Tipo</label>
        <div class="chips">
          <label><input type="radio" name="type" value="training"> Allenamento</label>
          <label><input type="radio" name="type" value="nutrition"> Dieta</label>
        </div>
      </div>
      <div><label for="title">Titolo</label><input id="title" type="text" required maxlength="200"></div>
      <div><label for="author">Autore</label><input id="author" type="text" maxlength="200"></div>
      <div><label for="validFrom">Valido dal</label><input id="validFrom" type="date" required></div>
      <div><label for="validTo">Valido fino al <span class="muted">(vuoto = fino al prossimo)</span></label><input id="validTo" type="date"></div>
      <div class="span"><label for="notes">Note <span class="muted">(facoltative, le legge anche Claude)</span></label><input id="notes" type="text" maxlength="2000"></div>
      <div class="span">
        <label for="preview">Testo che vedrà Claude</label>
        <textarea id="preview" spellcheck="false" wrap="off"></textarea>
        <div class="hint">Controlla che le colonne siano allineate. Puoi correggere il testo prima di salvare.</div>
      </div>
    </div>
    <div class="actions"><button id="save" type="submit">Salva documento</button><button id="cancel" class="ghost" type="button">Annulla</button></div>
  </form>
  <table><thead><tr><th>Tipo</th><th>Titolo</th><th>Validità</th><th></th><th></th></tr></thead><tbody id="list"><tr><td colspan="5" class="empty">Caricamento…</td></tr></tbody></table>
</section>

${sharingSection(u, opts.sharing)}

<section class="card" id="profilo">
  <h2>Profilo</h2>
  <p class="sub">Serve a riconoscerti nei documenti (il caricamento ti avvisa se il PDF sembra di qualcun altro) e lo legge Claude.</p>
  <form method="post" action="/profile">
    <div class="grid">
      ${input("firstName", "Nome", u.firstName, 'required maxlength="80" autocomplete="given-name"')}
      ${input("lastName", "Cognome", u.lastName, 'maxlength="80" autocomplete="family-name"')}
      <div class="span"><label for="otherNames">Altri nomi con cui compari nei documenti <span class="muted">(separati da virgola)</span></label><input id="otherNames" name="otherNames" value="${esc(u.otherNames ?? "")}" maxlength="300" placeholder="es. Fabio Giovanni, Della Fiorentina Fabio"></div>
      ${input("birthDate", "Data di nascita", u.birthDate, 'type="date"')}
      ${input("email", "Email", u.email, 'type="email" maxlength="200" autocomplete="email"')}
      <div class="span"><label for="profileNotes">Note per Claude <span class="muted">(obiettivi, infortuni, allergie… quello che vuoi che sappia)</span></label><textarea id="profileNotes" name="notes" rows="3" maxlength="1000">${esc(u.notes ?? "")}</textarea></div>
    </div>
    <div class="actions"><button type="submit">Salva profilo</button></div>
  </form>
</section>
</div>
<script type="application/json" id="config">${json}</script>
<script type="module" src="/app.js"></script>`;

	return new Response(`<!doctype html><html lang="it"><head>${HEAD}<style>${STYLE}${DASH_STYLE}</style></head><body>${body}</body></html>`, {
		headers: {
			...BASE_HEADERS,
			"Content-Security-Policy":
				"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; " +
				"style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
		},
	});
}

// --- Admin (user management) -------------------------------------------------

const ADMIN_STYLE = `
.pill{display:inline-block;font-size:11px;padding:1px 7px;border-radius:999px;background:#f5f5f4;color:var(--muted);margin-right:4px}
.pill.on{background:var(--ok-soft);color:var(--ok)}
.pill.off{background:var(--bad-soft);color:var(--bad)}
.codecell{font-family:ui-monospace,Menlo,monospace;font-size:13px;white-space:nowrap}
#created{margin-top:16px}
.svc{border-top:1px solid var(--line);padding:16px 0}
.svc:first-child{border-top:0;padding-top:4px}
.svc-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.svc-head h3{margin:0;font-size:15px}
.svc-head .spacer{flex:1}
.svc .grid{margin-top:4px}
#created textarea{font-size:13px;height:170px;margin-top:8px}
.create{display:grid;grid-template-columns:1fr 1fr 160px auto;gap:10px;align-items:end}
.create label{margin-top:0}
td.act>*{vertical-align:middle;margin-left:6px}
details.menu{position:relative;display:inline-block}
details.menu>summary{list-style:none;cursor:pointer;user-select:none}
details.menu>summary::-webkit-details-marker{display:none}
.menu-list{position:absolute;right:0;top:calc(100% + 4px);z-index:10;background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.12);padding:4px;min-width:170px;display:flex;flex-direction:column}
.menu-item{background:transparent!important;color:var(--ink)!important;border:0!important;text-align:left;font-weight:500!important;font-size:14px!important;padding:8px 10px!important;border-radius:6px!important}
.menu-item:hover{background:#f5f5f4!important}
.menu-item.bad{color:var(--bad)!important}
@media (max-width:820px){.create{grid-template-columns:1fr}}
`;

export function adminLoginPage(opts: { error?: string }, status = 200) {
	return small(
		`<h1>Gestione utenti</h1>
<p>Area riservata all'amministratore di vitals.</p>
${opts.error ? `<div class="err">${esc(opts.error)}</div>` : ""}
<form method="post" action="/admin/login">
  <label for="password">Password admin</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  <button class="full" type="submit">Entra</button>
</form>`,
		status,
	);
}

export function adminPage(config: { baseUrl: string; mcpUrl: string; providers: { id: string; label: string }[] }) {
	const json = JSON.stringify(config).replace(/</g, "\\u003c");
	const body = `<div class="wrap">
<header>
  ${LOGO.replace("vitals</div>", "vitals · utenti</div>")}
  <div class="who"><form class="inline" method="post" action="/admin/logout"><button class="ghost" type="submit">Esci</button></form></div>
</header>

<section class="card">
  <h2>Nuovo utente</h2>
  <p class="sub">Crea la persona e il suo codice invito. Lei poi entra nella sua pagina e fa il resto (profilo, Garmin, Withings, documenti).</p>
  <form id="createForm" class="create">
    <div><label for="firstName">Nome</label><input id="firstName" required maxlength="80"></div>
    <div><label for="lastName">Cognome</label><input id="lastName" maxlength="80"></div>
    <div><label for="userId">Id <span class="muted">(facoltativo)</span></label><input id="userId" maxlength="40" placeholder="dal nome"></div>
    <div><button type="submit">Crea</button></div>
  </form>
  <div id="status"></div>
  <div id="created" hidden>
    <div class="okmsg" id="createdTitle"></div>
    <label for="message">Messaggio da mandare <span class="muted">(contiene il codice: mandalo solo a lei/lui)</span></label>
    <textarea id="message" readonly></textarea>
    <div class="actions"><button type="button" id="copyMessage">Copia messaggio</button><button type="button" class="ghost" id="closeCreated">Chiudi</button></div>
  </div>
</section>

<section class="card">
  <h2>Utenti</h2>
  <p class="sub">"Ultimo uso" conta sia la pagina personale sia Claude. Revocare chiude subito pagina e connettore; i dati restano.</p>
  <table><thead><tr><th>Persona</th><th class="hide">Collegamenti</th><th class="hide">Ultimo uso</th><th>Codice</th><th></th></tr></thead>
  <tbody id="users"><tr><td colspan="5" class="empty">Caricamento…</td></tr></tbody></table>
</section>

<section class="card">
  <h2>Servizi</h2>
  <p class="sub">I servizi che le persone possono collegare. Un servizio spento o senza le credenziali necessarie sparisce dalle pagine e da Claude; i collegamenti delle persone restano per quando lo riattivi. Le credenziali sono cifrate e non vengono mai mostrate.</p>
  <div id="serviceStatus"></div>
  <div id="services"><p class="muted">Caricamento…</p></div>
</section>
</div>
<script type="application/json" id="config">${json}</script>
<script type="module" src="/admin-page.js"></script>`;
	return new Response(`<!doctype html><html lang="it"><head>${HEAD}<style>${STYLE}${DASH_STYLE}${ADMIN_STYLE}</style></head><body>${body}</body></html>`, {
		headers: {
			...BASE_HEADERS,
			"Content-Security-Policy":
				"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
		},
	});
}
