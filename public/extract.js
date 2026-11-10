// Layout-preserving text extraction (like `pdftotext -layout`), run in the browser at upload time.
// Each text item is placed on a character grid by its x position, so side-by-side columns
// (e.g. FABIOLA | FABIO in coach Alex's programs) stay side by side instead of being interleaved.
// Shared by the upload page and by scripts/test-extract.mjs (Node), hence plain JS with no imports.

/**
 * @param {any} pdfjs   the pdfjs-dist module (getDocument)
 * @param {Uint8Array} data  PDF bytes
 * @returns {Promise<{ text: string, pages: number }>}
 */
export async function extractLayoutText(pdfjs, data) {
	const task = pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false });
	const doc = await task.promise;
	const out = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const page = await doc.getPage(n);
		const content = await page.getTextContent();
		out.push(`--- page ${n} ---\n` + layoutPage(content.items));
		page.cleanup();
	}
	const pages = doc.numPages;
	await task.destroy();
	return { text: out.join("\n\n").trim() + "\n", pages };
}

/** @param {any[]} rawItems */
export function layoutPage(rawItems) {
	const items = rawItems
		.filter((it) => typeof it.str === "string" && it.str.trim() !== "")
		.map((it) => {
			const t = it.transform; // [a, b, c, d, x, y]
			const size = Math.hypot(t[2], t[3]) || it.height || 10;
			return { str: it.str.replace(/\s+/g, " "), x: t[4], y: t[5], w: it.width, size };
		});
	if (items.length === 0) return "";

	// Character width: median of item width / length, clamped to something sane.
	const widths = items.filter((i) => i.w > 0 && i.str.length > 1).map((i) => i.w / i.str.length).sort((a, b) => a - b);
	const charW = Math.min(Math.max(widths.length ? widths[Math.floor(widths.length / 2)] : 5, 2.5), 12);
	const minX = Math.min(...items.map((i) => i.x));

	// Group into lines: top to bottom, items whose baseline is within ~40% of the font size.
	items.sort((a, b) => b.y - a.y || a.x - b.x);
	const lines = [];
	for (const it of items) {
		const line = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(2, it.size * 0.4));
		if (line) line.items.push(it);
		else lines.push({ y: it.y, size: it.size, items: [it] });
	}
	lines.sort((a, b) => b.y - a.y);

	const rows = [];
	let prev = null;
	for (const line of lines) {
		// Keep a blank line where the vertical gap is big (paragraph / block break).
		if (prev && prev.y - line.y > Math.max(prev.size, line.size) * 2.2) rows.push("");
		prev = line;

		line.items.sort((a, b) => a.x - b.x);
		let row = "";
		let lastEndX = -Infinity;
		for (const it of line.items) {
			const col = Math.round((it.x - minX) / charW);
			if (row.length < col) row = row.padEnd(col, " ");
			else if (row.length && !row.endsWith(" ") && it.x - lastEndX > charW * 0.3) row += " ";
			row += it.str;
			lastEndX = it.x + it.w;
		}
		rows.push(row.replace(/\s+$/, ""));
	}
	return rows.join("\n").replace(/\n{3,}/g, "\n\n");
}

/** Guesses for the upload form, from the extracted text. */
export function guessMetadata(text, people) {
	const upper = text.toUpperCase();
	const count = (re) => (upper.match(re) ?? []).length;
	// The documents are Italian: these keywords match their content, not the UI language.
	const nutrition = count(/PIANO NUTRIZIONALE|PIANO ALIMENTARE|COLAZIONE|SPUNTINO|PRANZO|CENA|\d+G /g);
	const training = count(/PROGRAMMA RUNNING|ALLENAMENTO|RISCALDAMENTO|RIPETUTE|DEFATICAMENTO|\/KM/g);
	const type = nutrition > training * 2 ? "nutrition" : training > nutrition * 2 ? "training" : null;

	// People whose name appears as a whole word (FABIO must not match inside FABIOLA).
	const found = people.filter((p) => new RegExp(`(^|[^A-ZÀ-Ü])${escapeRe(p.name.toUpperCase())}([^A-ZÀ-Ü]|$)`).test(upper));

	// "VALIDO DA 19/10 A 15/11" or "dal 19/10/2026 al 15/11/2026"
	let validFrom = null;
	let validTo = null;
	const m = upper.match(/(?:VALIDO\s+)?DAL?\s+(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\s+(?:A|AL)\s+(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?/);
	if (m) {
		const now = new Date();
		const year = (y) => (y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : null);
		let fromY = year(m[3]);
		let toY = year(m[6]);
		const fromM = Number(m[2]);
		const toM = Number(m[5]);
		if (!fromY) {
			fromY = now.getFullYear();
			// A plan starting in e.g. December uploaded in January belongs to last year.
			if (fromM - (now.getMonth() + 1) > 6) fromY--;
			else if (now.getMonth() + 1 - fromM > 6) fromY++;
		}
		if (!toY) toY = toM < fromM ? fromY + 1 : fromY;
		validFrom = iso(fromY, fromM, Number(m[1]));
		validTo = iso(toY, toM, Number(m[4]));
	}
	return { type, people: found.map((p) => p.id), validFrom, validTo };
}

function iso(y, m, d) {
	return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function escapeRe(s) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
