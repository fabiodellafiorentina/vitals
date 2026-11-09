import * as pdfjs from "./vendor/pdf.min.mjs";
import { extractLayoutText, guessMetadata } from "./extract.js";

pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";

const config = JSON.parse(document.getElementById("config").textContent);
const $ = (id) => document.getElementById(id);
const TYPE_LABEL = { training: "Allenamento", nutrition: "Dieta" };

// --- Copy buttons ------------------------------------------------------------

for (const btn of document.querySelectorAll("[data-copy]")) {
	btn.addEventListener("click", async () => {
		await navigator.clipboard.writeText($(btn.dataset.copy).textContent.trim());
		const old = btn.textContent;
		btn.textContent = "Copiato";
		setTimeout(() => (btn.textContent = old), 1500);
	});
}

// --- Documents: pick, extract, check, save -------------------------------------

const drop = $("drop");
const fileInput = $("file");
const form = $("form");
const status = $("status");
let current = null; // { file, pages }
// Last author used per type by this person (from their documents): pre-fills the Author field.
const lastAuthor = {};

function show(...msgs) {
	status.innerHTML = "";
	for (const [kind, msg] of msgs) {
		if (!msg) continue;
		const div = document.createElement("div");
		div.className = { error: "err", ok: "okmsg", warn: "warnmsg" }[kind] ?? "muted";
		div.textContent = msg;
		status.append(div);
	}
}

drop.addEventListener("click", () => fileInput.click());
drop.addEventListener("dragover", (e) => {
	e.preventDefault();
	drop.classList.add("over");
});
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
	e.preventDefault();
	drop.classList.remove("over");
	if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]);
});
fileInput.addEventListener("change", () => fileInput.files[0] && pick(fileInput.files[0]));

async function pick(file) {
	if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return show(["error", "Serve un file PDF."]);
	form.hidden = true;
	show(["info", `Leggo ${file.name}…`]);
	try {
		const { text, pages } = await extractLayoutText(pdfjs, new Uint8Array(await file.arrayBuffer()));
		current = { file, pages };
		const g = fill(file, text);
		const msgs = [];
		const content = text.replace(/--- pagina \d+ ---/g, "").trim();
		if (content.length < 50) {
			msgs.push(["error", "Non ho trovato testo nel PDF: probabilmente è una scansione. Si può salvare solo scrivendo il testo a mano qui sotto."]);
		} else {
			msgs.push(["info", `${pages} pagine lette. Controlla i dati e il testo, poi salva.`]);
			// Is it really this person's document?
			const mine = guessMetadata(text, config.names.map((n) => ({ id: n, name: n }))).people;
			if (mine.length === 0) {
				msgs.push(["warn", `Nel PDF non trovo il tuo nome (${config.names.join(", ")}): sei sicuro che sia tuo? Se compari con un altro nome, aggiungilo nel Profilo.`]);
			}
		}
		if (!g.type) msgs.push(["warn", "Non riesco a capire se è un allenamento o una dieta: sceglilo tu."]);
		show(...msgs);
		form.hidden = false;
	} catch (err) {
		console.error(err);
		show(["error", "Non riesco a leggere questo PDF: " + (err?.message ?? err)]);
	}
}

function fill(file, text) {
	const g = guessMetadata(text, []);
	form.reset();
	for (const r of form.elements.type) r.checked = r.value === g.type;
	$("validFrom").value = g.validFrom ?? config.today;
	$("validTo").value = g.validTo ?? "";
	$("author").value = g.type ? lastAuthor[g.type] ?? "" : "";
	$("title").value = defaultTitle(g, file);
	$("preview").value = text;
	return g;
}

function defaultTitle(g, file) {
	if (g.type === "training" && g.validFrom) {
		const fmt = (d) => d.slice(8, 10) + "/" + d.slice(5, 7);
		return `Programma running ${fmt(g.validFrom)}${g.validTo ? "–" + fmt(g.validTo) : ""}`;
	}
	return file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
}

// Changing type re-suggests the author if the field still holds a suggestion.
form.addEventListener("change", (e) => {
	if (e.target.name !== "type") return;
	const author = $("author");
	if (!author.value || Object.values(lastAuthor).includes(author.value)) author.value = lastAuthor[e.target.value] ?? "";
});

$("cancel").addEventListener("click", () => {
	form.hidden = true;
	current = null;
	fileInput.value = "";
	show();
});

form.addEventListener("submit", async (e) => {
	e.preventDefault();
	if (!current) return;
	const type = form.elements.type.value;
	if (!type) return show(["error", "Scegli se è un allenamento o una dieta."]);
	const meta = {
		type,
		title: $("title").value,
		author: $("author").value,
		validFrom: $("validFrom").value,
		validTo: $("validTo").value || null,
		notes: $("notes").value,
		pages: current.pages,
	};
	const body = new FormData();
	body.append("file", current.file);
	body.append("text", $("preview").value);
	body.append("meta", JSON.stringify(meta));
	$("save").disabled = true;
	try {
		const res = await fetch("/api/plans", { method: "POST", body });
		const data = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(data.error ?? `Errore ${res.status}`);
		form.hidden = true;
		current = null;
		fileInput.value = "";
		show(["ok", `Salvato: ${data.title}. Claude lo vede da subito.`]);
		await load();
	} catch (err) {
		show(["error", err.message]);
	} finally {
		$("save").disabled = false;
	}
});

// --- Documents list ------------------------------------------------------------

const fmtDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

/** The plan in force per type is "in corso" (or "scaduto"), later ones "prossimo". */
function badges(plans) {
	const out = new Map();
	for (const type of Object.keys(TYPE_LABEL)) {
		const mine = plans.filter((p) => p.type === type);
		const now = mine
			.filter((p) => p.validFrom <= config.today)
			.sort((a, b) => b.validFrom.localeCompare(a.validFrom) || b.uploadedAt.localeCompare(a.uploadedAt))[0];
		if (now) out.set(now.id, now.validTo && now.validTo < config.today ? ["scaduto", ""] : ["in corso", "now"]);
		for (const p of mine) if (p.validFrom > config.today) out.set(p.id, ["prossimo", "next"]);
	}
	return out;
}

function el(tag, props = {}, ...children) {
	const e = Object.assign(document.createElement(tag), props);
	e.append(...children);
	return e;
}

async function load() {
	const list = $("list");
	const res = await fetch("/api/plans");
	if (res.status === 401) return location.reload();
	const plans = await res.json();
	// Newest first: the first author found per type is the latest one.
	for (const k of Object.keys(lastAuthor)) delete lastAuthor[k];
	for (const p of [...plans].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))) {
		if (p.author && !lastAuthor[p.type]) lastAuthor[p.type] = p.author;
	}
	list.innerHTML = "";
	if (plans.length === 0) {
		list.append(el("tr", {}, el("td", { colSpan: 5, className: "empty", textContent: "Nessun documento ancora." })));
		return;
	}
	const b = badges(plans);
	for (const p of plans) {
		const [label, cls] = b.get(p.id) ?? ["archivio", ""];
		const title = el("td", {}, p.title);
		if (p.author) title.append(el("div", { className: "muted", textContent: p.author }));
		const act = el("td", { className: "act" });
		for (const [txt, href] of [["PDF", `/plans/${p.id}/pdf`], ["Testo", `/plans/${p.id}/text`]]) {
			act.append(el("a", { className: "btn ghost", href, target: "_blank", rel: "noopener", textContent: txt }));
		}
		const del = el("button", { className: "danger", textContent: "Elimina" });
		del.addEventListener("click", async () => {
			if (!confirm(`Eliminare "${p.title}"? Claude non lo vedrà più.`)) return;
			const r = await fetch(`/api/plans/${p.id}`, { method: "DELETE" });
			if (!r.ok) return show(["error", (await r.json().catch(() => ({}))).error ?? "Eliminazione non riuscita."]);
			await load();
		});
		act.append(del);
		list.append(
			el(
				"tr",
				{},
				el("td", {}, el("span", { className: "type", textContent: TYPE_LABEL[p.type] })),
				title,
				el("td", { textContent: `${fmtDate(p.validFrom)}${p.validTo ? " → " + fmtDate(p.validTo) : " →"}` }),
				el("td", {}, el("span", { className: `badge ${cls}`, textContent: label })),
				act,
			),
		);
	}
}

load();

// Flash messages come as ?ok= / ?err=: drop them from the URL so a reload doesn't show them again.
if (location.search) history.replaceState(null, "", location.pathname + location.hash);
