// User-management page (/admin).
const config = JSON.parse(document.getElementById("config").textContent);
const $ = (id) => document.getElementById(id);
const pretty = (code) => code.match(/.{1,4}/g).join("-");

function show(kind, msg) {
	const status = $("status");
	status.innerHTML = "";
	if (msg) status.append(el("div", { className: kind === "error" ? "err" : "okmsg", textContent: msg }));
}

function el(tag, props = {}, ...children) {
	const e = Object.assign(document.createElement(tag), props);
	e.append(...children);
	return e;
}

async function api(method, path, body) {
	const res = await fetch(path, {
		method,
		headers: body ? { "Content-Type": "application/json" } : {},
		body: body ? JSON.stringify(body) : undefined,
	});
	if (res.status === 401) location.reload();
	const data = res.status === 204 ? null : await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
	return data;
}

/** The message to send to the person: link, code and the two things to do. */
function invitation(firstName, code) {
	return [
		`Hi ${firstName}! I set you up on vitals, so you can use your Garmin and Withings data and your training and diet plans with Claude.`,
		``,
		`1. Sign in at ${config.baseUrl} with this code: ${pretty(code)}`,
		`   There you complete your profile, connect Garmin and Withings and upload your PDFs.`,
		`2. In Claude: Settings → Connectors → Add custom connector → ${config.mcpUrl}`,
		`   and connect it with the same code.`,
		``,
		`The code is personal: don't share it.`,
	].join("\n");
}

function showInvitation(title, firstName, code) {
	$("createdTitle").textContent = title;
	$("message").value = invitation(firstName, code);
	$("created").hidden = false;
	$("created").scrollIntoView({ behavior: "smooth", block: "center" });
}

$("copyMessage").addEventListener("click", async () => {
	await navigator.clipboard.writeText($("message").value);
	$("copyMessage").textContent = "Copied";
	setTimeout(() => ($("copyMessage").textContent = "Copy message"), 1500);
});
$("closeCreated").addEventListener("click", () => {
	$("created").hidden = true;
	$("message").value = "";
});

$("createForm").addEventListener("submit", async (e) => {
	e.preventDefault();
	const firstName = $("firstName").value.trim();
	try {
		const { id, code } = await api("POST", "/admin/api/users", { firstName, lastName: $("lastName").value, id: $("userId").value });
		e.target.reset();
		show();
		showInvitation(`Created ${firstName} (id: ${id}).`, firstName, code);
		await load();
	} catch (err) {
		show("error", err.message);
	}
});

// --- List ----------------------------------------------------------------------

function ago(iso) {
	if (!iso) return "never";
	const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
	if (min < 60) return "in the last hour";
	if (min < 60 * 24) return `${Math.round(min / 60)} hours ago`;
	const days = Math.round(min / 1440);
	return days === 1 ? "yesterday" : days < 30 ? `${days} days ago` : iso.slice(0, 10);
}

const pill = (text, cls) => el("span", { className: `pill ${cls}`, textContent: text });

async function load() {
	const users = await api("GET", "/admin/api/users");
	const body = $("users");
	body.innerHTML = "";
	if (!users.length) {
		body.append(el("tr", {}, el("td", { colSpan: 5, className: "empty", textContent: "No users. Create the first one above." })));
		return;
	}
	for (const u of users) {
		const name = [u.firstName, u.lastName].filter(Boolean).join(" ");
		const active = !!u.code;

		const who = el("td", {}, el("strong", { textContent: name }), el("div", { className: "muted", textContent: `id: ${u.id}` }));
		const links = el(
			"td",
			{ className: "hide" },
			...config.providers.map((p) => pill(p.label, u.connections.includes(p.id) ? "on" : "")),
			pill(`${u.documents} doc`, u.documents ? "on" : ""),
		);
		if (u.sharesWith.length) links.append(el("div", { className: "muted", textContent: `shares with: ${u.sharesWith.join(", ")}` }));
		const seen = el("td", { className: "hide", textContent: ago(u.lastSeenAt) });

		// Code: hidden until "Show", copyable as a ready-made message.
		const code = el("td", { className: "codecell" });
		if (active) {
			const value = el("span", { textContent: "••••-••••-••••" });
			const toggle = el("button", { className: "ghost", textContent: "Show" });
			toggle.addEventListener("click", () => {
				const hidden = value.textContent.startsWith("•");
				value.textContent = hidden ? pretty(u.code) : "••••-••••-••••";
				toggle.textContent = hidden ? "Hide" : "Show";
			});
			code.append(value, " ", toggle);
		} else {
			code.append(pill("revoked", "off"));
		}

		const act = el("td", { className: "act" });
		// Actions in a dropdown ("Actions ▾"): only "Open page" stays visible next to it.
		const menu = el("details", { className: "menu" });
		const items = el("div", { className: "menu-list" });
		menu.append(el("summary", { className: "btn ghost", textContent: "Actions ▾" }), items);
		const button = (text, cls, fn) => {
			const b = el("button", { className: `menu-item ${cls}`, type: "button", textContent: text });
			b.addEventListener("click", async () => {
				menu.open = false;
				b.disabled = true;
				try {
					await fn();
				} catch (err) {
					show("error", err.message);
				} finally {
					b.disabled = false;
				}
			});
			items.append(b);
		};
		act.append(menu);
		if (active) {
			button("Message", "", async () => showInvitation(`${name}'s code.`, u.firstName, u.code));
			button("New code", "", async () => {
				if (!confirm(`New code for ${name}? The old one stops working at once, in Claude too.`)) return;
				const { code } = await api("POST", `/admin/api/users/${u.id}/code`);
				showInvitation(`New code for ${name}: the old one no longer works, and Claude must be reconnected too.`, u.firstName, code);
				await load();
			});
			button("Revoke", "bad", async () => {
				if (!confirm(`Revoke ${name}'s access? Page and Claude are closed at once; the data stays.`)) return;
				await api("POST", `/admin/api/users/${u.id}/revoke`);
				$("closeCreated").click(); // the old message holds a code that no longer works
				show("ok", `${name}'s access revoked.`);
				await load();
			});
		} else {
			button("Re-enable", "", async () => {
				const { code } = await api("POST", `/admin/api/users/${u.id}/code`);
				showInvitation(`${name} re-enabled with a new code.`, u.firstName, code);
				await load();
			});
		}
		button("Delete", "bad", async () => {
			const typed = prompt(`Delete ${name} with documents, PDFs and connections. This cannot be undone.\n\nTo confirm, type: ${u.firstName}`);
			if (typed === null) return;
			await api("DELETE", `/admin/api/users/${u.id}`, { confirm: typed });
			$("closeCreated").click();
			show("ok", `${name} deleted.`);
			await load();
		});
		// Opens the person's page as them, in this tab ("Back to admin" comes back here).
		const open = el("form", { method: "post", action: `/admin/users/${encodeURIComponent(u.id)}/open`, className: "inline" });
		open.append(el("button", { className: "ghost", type: "submit", textContent: "Open page" }));
		act.append(open);

		body.append(el("tr", {}, who, links, seen, code, act));
	}
}

load().catch((err) => show("error", err.message));

// --- Services (connector registry) ------------------------------------------------

function serviceStatus(kind, msg) {
	const box = $("serviceStatus");
	box.innerHTML = "";
	if (msg) box.append(el("div", { className: kind === "error" ? "err" : "okmsg", textContent: msg }));
}

async function loadServices() {
	const list = await api("GET", "/admin/api/services");
	const box = $("services");
	box.innerHTML = "";
	for (const s of list) {
		const state = s.available ? ["active", "on"] : !s.enabled ? ["off", ""] : ["needs setup", "off"];
		const toggle = el("button", { className: "ghost", type: "button", textContent: s.enabled ? "Turn off" : "Turn on" });
		toggle.addEventListener("click", async () => {
			try {
				await api("PUT", `/admin/api/services/${s.id}`, { enabled: !s.enabled });
				serviceStatus("ok", `${s.label} turned ${s.enabled ? "off" : "on"}.`);
				await Promise.all([loadServices(), load()]);
			} catch (err) {
				serviceStatus("error", err.message);
			}
		});
		const card = el(
			"div",
			{ className: "svc" },
			el("div", { className: "svc-head" }, el("h3", { textContent: s.label }), pill(state[0], state[1]), el("span", { className: "spacer" }), toggle),
			el("p", { className: "muted", style: "margin:6px 0 0", textContent: `${s.description} · ${s.kind === "oauth" ? "OAuth" : "each user's personal key"}` }),
		);
		if (s.callbackUrl) {
			const id = `cb-${s.id}`;
			const copy = el("button", { className: "ghost", type: "button", textContent: "Copy" });
			copy.addEventListener("click", () => navigator.clipboard.writeText(s.callbackUrl));
			card.append(
				el("label", { textContent: "Callback URL to register with the service" }),
				el("div", { className: "copy" }, el("span", { id, textContent: s.callbackUrl }), copy),
			);
		}
		if (s.fields.length) {
			const form = el("form", { className: "grid" });
			for (const f of s.fields) {
				const src = f.source === "cloudflare" ? " · from Cloudflare secrets" : f.source === "admin" ? "" : "";
				const input = el("input", {
					name: f.key,
					type: f.secret ? "password" : "text",
					autocomplete: "off",
					value: f.secret ? "" : f.value,
					placeholder: f.secret ? (f.set ? "set ✓ — leave empty to keep it" : "required") : f.optional ? "optional" : "",
				});
				const label = el("label", { textContent: f.label }, el("span", { className: "muted", textContent: (f.set ? " ✓" : f.optional ? "" : " (required)") + src }));
				const wrap = el("div", {}, label, input);
				if (f.help) wrap.append(el("div", { className: "hint", textContent: f.help }));
				form.append(wrap);
			}
			form.append(el("div", { className: "span actions" }, el("button", { type: "submit", textContent: "Save credentials" })));
			form.addEventListener("submit", async (e) => {
				e.preventDefault();
				const values = Object.fromEntries(s.fields.map((f) => [f.key, form.elements[f.key].value]));
				try {
					await api("PUT", `/admin/api/services/${s.id}`, { values });
					serviceStatus("ok", `${s.label} credentials saved.`);
					await loadServices();
				} catch (err) {
					serviceStatus("error", err.message);
				}
			});
			card.append(form);
		}
		box.append(card);
	}
}

loadServices().catch((err) => serviceStatus("error", err.message));

// One dropdown open at a time; a click outside closes it.
document.addEventListener("click", (e) => {
	for (const d of document.querySelectorAll("details.menu[open]")) if (!d.contains(e.target)) d.open = false;
});
document.addEventListener("toggle", (e) => {
	if (e.target.matches?.("details.menu") && e.target.open) {
		for (const d of document.querySelectorAll("details.menu[open]")) if (d !== e.target) d.open = false;
	}
}, true);
