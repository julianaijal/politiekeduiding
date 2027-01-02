import fs from "node:fs";
import path from "node:path";

// Both callers (the Astro prerender that writes dist/sitemap.xml and
// the standalone Node script that runs check:docs) invoke `npm run`
// from `apps/politiek`, so `process.cwd()` resolves to the app root
// in both contexts. Reading the source tree directly keeps one scan
// authoritative — the same .astro files the router turns into pages
// are the files this helper turns into the sitemap's static routes.
const pagesRoot = path.resolve(process.cwd(), "src/pages");

function walk(dir, prefix) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full, rel));
      continue;
    }
    if (!entry.name.endsWith(".astro")) continue;
    if (rel.includes("[")) continue;
    if (rel === "404.astro") continue;
    out.push(rel);
  }
  return out;
}

function routeFromFile(rel) {
  let route = rel.slice(0, -".astro".length);
  if (route === "index") return "/";
  if (route.endsWith("/index")) route = route.slice(0, -"/index".length);
  return `/${route}/`;
}

/**
 * List every static route on the site, derived from `.astro` files in
 * `src/pages/` that do not carry a `[param]` in their path. The 404
 * page is excluded. Dynamic routes (motion, dossier, debat, fractie,
 * wet, uitslag) are emitted elsewhere — this helper only covers the
 * handful of fixed pages whose URL is baked into the source tree.
 *
 * The output is sorted so the sitemap and the drift checks produce a
 * stable order on every build.
 */
export function listStaticRoutes() {
  return walk(pagesRoot, "").map(routeFromFile).sort();
}
