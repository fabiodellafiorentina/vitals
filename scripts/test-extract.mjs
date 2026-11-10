// Usage: node scripts/test-extract.mjs <file.pdf> [...]
// Runs the same extraction as the upload page, to check a new PDF format before uploading it.
import { readFile } from "node:fs/promises";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractLayoutText, guessMetadata } from "../public/extract.js";

const people = [
	{ id: "fabio", name: "Fabio" },
	{ id: "fabiola", name: "Fabiola" },
];
for (const file of process.argv.slice(2)) {
	const { text, pages } = await extractLayoutText(pdfjs, new Uint8Array(await readFile(file)));
	console.log(`##### ${file} (${pages} pages, ${text.length} characters)`);
	console.log(JSON.stringify(guessMetadata(text, people)));
	console.log(text);
}
