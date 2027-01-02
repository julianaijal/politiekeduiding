import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  TITLE_MIN,
  TITLE_MAX,
  DESC_MIN,
  DESC_MAX,
} from "../src/lib/seo.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const distRoot = path.resolve(here, "../dist");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith(".html")) out.push(p);
  }
  return out;
}

const titleRe = /<title>([^<]*)<\/title>/;
// Astro emits attributes double-quoted; a literal `"` inside a value is
// escaped to `&quot;`, so stopping at `"` is safe. A literal `'` is a
// valid content character and must NOT terminate the capture.
const descRe = /<meta\s+name="description"\s+content="([^"]*)"/;

function decode(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

if (!fs.existsSync(distRoot)) {
  console.error(`dist/ missing at ${distRoot}; run npm run build first.`);
  process.exit(1);
}

const pages = walk(distRoot);
const failures = [];
const stats = {
  pages: 0,
  tOutOfRange: 0,
  dOutOfRange: 0,
};

for (const file of pages) {
  const rel = path.relative(distRoot, file);
  const html = fs.readFileSync(file, "utf8");
  const title = decode((html.match(titleRe) || [])[1] || "");
  const desc = decode((html.match(descRe) || [])[1] || "");
  stats.pages += 1;
  // 404.html carries a deliberate noindex and keeps its short "Niet gevonden"
  // copy so it stays honest for crawlers. The SEO band does not apply.
  if (rel === "404.html") continue;
  if (!title) {
    failures.push(`${rel}: <title> missing`);
  } else if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
    stats.tOutOfRange += 1;
    failures.push(`${rel}: title length ${title.length} outside [${TITLE_MIN}, ${TITLE_MAX}] — ${JSON.stringify(title)}`);
  }
  if (!desc) {
    failures.push(`${rel}: description missing`);
  } else if (desc.length < DESC_MIN || desc.length > DESC_MAX) {
    stats.dOutOfRange += 1;
    failures.push(`${rel}: description length ${desc.length} outside [${DESC_MIN}, ${DESC_MAX}] — ${JSON.stringify(desc)}`);
  }
}

if (failures.length > 0) {
  console.error(`SEO length check failed on ${failures.length} issues across ${stats.pages} pages:`);
  for (const failure of failures.slice(0, 40)) console.error(`- ${failure}`);
  if (failures.length > 40) console.error(`... and ${failures.length - 40} more`);
  process.exit(1);
}

console.log(
  `SEO length check passed: ${stats.pages} pages, all titles in [${TITLE_MIN}, ${TITLE_MAX}] and all descriptions in [${DESC_MIN}, ${DESC_MAX}].`,
);
