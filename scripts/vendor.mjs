// Copies pdf.js into public/vendor so the upload page serves it from our own domain (no CDN).
import { copyFile, mkdir } from "node:fs/promises";

const from = new URL("../node_modules/pdfjs-dist/build/", import.meta.url);
const to = new URL("../public/vendor/", import.meta.url);
await mkdir(to, { recursive: true });
for (const f of ["pdf.min.mjs", "pdf.worker.min.mjs"]) await copyFile(new URL(f, from), new URL(f, to));
