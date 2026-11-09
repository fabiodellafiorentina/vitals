#!/usr/bin/env node
// Gestione utenti di vitals, da riga di comando (usa wrangler, quindi il tuo login Cloudflare).
//
//   npm run user -- add <Nome> [Cognome] [--id <id>]   crea l'utente e stampa il suo codice invito
//   npm run user -- list                              utenti, collegamenti, documenti, codici attivi
//   npm run user -- code <id>                         nuovo codice (quello vecchio smette di funzionare)
//   npm run user -- revoke <id>                       toglie l'accesso (i dati restano)
//   npm run user -- delete <id>                       cancella utente, documenti e PDF
//
// Aggiungi --local per lavorare sul database di `npm run dev` invece che su quello pubblicato.
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";

const args = process.argv.slice(2);
const local = args.includes("--local");
const flag = (name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--id"));
const [command, ...rest] = positional;
const where = local ? "--local" : "--remote";

function wrangler(...cmd) {
	return execFileSync("npx", ["wrangler", ...cmd, ...(process.env.WRANGLER_CONFIG ? ["-c", process.env.WRANGLER_CONFIG] : [])], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
function sql(command) {
	const out = wrangler("d1", "execute", "vitals", where, "--json", "--command", command);
	return JSON.parse(out)[0]?.results ?? [];
}
const q = (s) => (s == null || s === "" ? "NULL" : "'" + String(s).replace(/'/g, "''") + "'");
const kvDel = (k) => wrangler("kv", "key", "delete", "--binding", "OAUTH_KV", where, k);

// 12 characters without look-alikes (no 0/o, 1/l/i): about 60 bits. Shown as xxxx-xxxx-xxxx.
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
function newCode() {
	return Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}
const pretty = (code) => code.match(/.{1,4}/g).join("-");

// Codes live in users.invite_code (NULL = revoked).
function issueCode(id) {
	const code = newCode();
	sql(`UPDATE users SET invite_code = ${q(code)}, updated_at = ${q(new Date().toISOString())} WHERE id = ${q(id)}`);
	return code;
}

function requireUser(id) {
	if (!id) fail("Manca l'id utente (vedi `npm run user -- list`).");
	const [user] = sql(`SELECT id, first_name, last_name FROM users WHERE id = ${q(id)}`);
	if (!user) fail(`Utente "${id}" non trovato.`);
	return user;
}

function fail(msg) {
	console.error(msg);
	process.exit(1);
}

function slug(s) {
	return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

switch (command) {
	case "add": {
		const [firstName, ...last] = rest;
		if (!firstName) fail("Uso: npm run user -- add <Nome> [Cognome] [--id <id>]");
		const id = flag("--id") ?? slug(firstName);
		if (!/^[a-z0-9-]{2,40}$/.test(id)) fail(`Id "${id}" non valido: usa lettere minuscole, numeri e trattini.`);
		if (sql(`SELECT id FROM users WHERE id = ${q(id)}`).length) fail(`Esiste già un utente "${id}": scegli un altro id con --id.`);
		const now = new Date().toISOString();
		const code = newCode();
		sql(
			`INSERT INTO users (id, first_name, last_name, invite_code, created_at, updated_at) ` +
				`VALUES (${q(id)}, ${q(firstName)}, ${q(last.join(" "))}, ${q(code)}, ${q(now)}, ${q(now)})`,
		);
		console.log(`Creato ${firstName}${last.length ? " " + last.join(" ") : ""} (id: ${id})`);
		console.log(`Codice invito: ${pretty(code)}`);
		console.log(`Pagina personale: https://vitals.dellafiorentina.com  ·  Connettore Claude: https://vitals.dellafiorentina.com/mcp`);
		break;
	}
	case "list": {
		const users = sql(
			"SELECT u.id, u.first_name, u.last_name, u.invite_code, (SELECT group_concat(c.provider, ', ') FROM connections c WHERE c.user_id = u.id) AS linked, " +
				"(SELECT COUNT(*) FROM plans p WHERE p.user_id = u.id) AS docs FROM users u ORDER BY u.created_at",
		);
		if (!users.length) console.log("Nessun utente. Crea il primo con: npm run user -- add <Nome> [Cognome]");
		for (const u of users) {
			console.log(
				`${u.id.padEnd(12)} ${`${u.first_name} ${u.last_name ?? ""}`.trim().padEnd(28)} ` +
					`collegati: ${(u.linked ?? "—").padEnd(18)} documenti ${u.docs}  ` +
					`codice ${u.invite_code ? pretty(u.invite_code) : "— (revocato)"}`,
			);
		}
		break;
	}
	case "code": {
		const user = requireUser(rest[0]);
		const code = issueCode(user.id);
		console.log(`Nuovo codice per ${user.first_name}: ${pretty(code)}`);
		console.log("Il vecchio non funziona più: va ricollegato anche il connettore in Claude.");
		break;
	}
	case "revoke": {
		const user = requireUser(rest[0]);
		sql(`UPDATE users SET invite_code = NULL WHERE id = ${q(user.id)}`);
		console.log(`Accesso revocato per ${user.first_name} (pagina e Claude). I dati restano: \`code ${user.id}\` per riattivarlo.`);
		break;
	}
	case "delete": {
		const user = requireUser(rest[0]);
		if (!args.includes("--yes")) fail(`Cancella ${user.first_name}, i suoi documenti e i PDF. Conferma con: npm run user -- delete ${user.id} --yes`);
		// Services that keep data outside the connections row (see disconnect() in src/providers): Withings tokens in KV.
		// The admin page runs every provider's disconnect(); here we can only do the known ones.
		const [w] = sql(`SELECT external_id FROM connections WHERE user_id = ${q(user.id)} AND provider = 'withings'`);
		if (w?.external_id) kvDel("withings:token:" + w.external_id);
		for (const { file_key } of sql(`SELECT file_key FROM plans WHERE user_id = ${q(user.id)}`)) {
			wrangler("r2", "object", "delete", `vitals/${file_key}`, where);
		}
		sql(
			`DELETE FROM connections WHERE user_id = ${q(user.id)}; ` +
				`DELETE FROM shares WHERE owner_id = ${q(user.id)} OR viewer_id = ${q(user.id)}; DELETE FROM share_codes WHERE owner_id = ${q(user.id)}; ` +
				`DELETE FROM plans WHERE user_id = ${q(user.id)}; DELETE FROM users WHERE id = ${q(user.id)};`,
		);
		console.log(`${user.first_name} cancellato.`);
		break;
	}
	default:
		console.log(
			[
				"npm run user -- add <Nome> [Cognome] [--id <id>]   crea utente + codice invito",
				"npm run user -- list                              elenco",
				"npm run user -- code <id>                         nuovo codice (revoca il vecchio)",
				"npm run user -- revoke <id>                       toglie l'accesso, tiene i dati",
				"npm run user -- delete <id> --yes                 cancella tutto",
				"(--local per il database di npm run dev)",
			].join("\n"),
		);
}
