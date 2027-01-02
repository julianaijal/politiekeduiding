#!/usr/bin/env node
//
// Export the 250 most recently changed motions from the ingest Worker's D1
// to apps/politiek/src/data/recent-changes.json, in the same shape
// fetch-recent-moties.mjs produces for the daily snapshot. Also writes the
// matching manifest with a sha256.
//
// Consumed by .github/workflows/cf-ingest-build-deploy.yml on each run
// where the Worker's /status reports a newer watermark than the committed
// PIPELINE_WATERMARK repo variable.
//
// Before migration 0005 the Worker stored the full OData Zaak in
// motions.raw_json and this script re-ran the summarize/build pipeline
// client-side. After 0005 the blob is gone. Ingest now normalises the
// Besluit/Stemming shape into votes and factions_per_vote, and writes
// the motion's DocumentNummer into motions.document_nummer (0006) and
// the per-faction verdeling into factions_per_vote.verdeling_* (0002,
// turned on by 0006). This script reads those relational rows and
// reassembles the same nested JSON the daily snapshot produces, without
// re-running OData-side summarisation.
//
// Env:
//   CLOUDFLARE_API_TOKEN       (bearer token with D1:Read on the database)
//   CLOUDFLARE_ACCOUNT_ID
//   CLOUDFLARE_D1_DATABASE_ID
//
// Writes the max gewijzigd_op seen to stdout (one line "watermark=<iso>")
// so the workflow can use it as the next PIPELINE_WATERMARK value without
// re-reading the file.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const repoRoot = path.resolve(here, "../../..");
const dataPath = path.join(appRoot, "src/data/recent-changes.json");
const manifestPath = path.join(appRoot, "src/data/recent-changes.manifest.json");

const token = requireEnv("CLOUDFLARE_API_TOKEN");
const accountId = requireEnv("CLOUDFLARE_ACCOUNT_ID");
const databaseId = requireEnv("CLOUDFLARE_D1_DATABASE_ID");

const base = "https://gegevensmagazijn.tweedekamer.nl/OData/v4/2.0/Zaak";
const TOP = 250;

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`missing required env var: ${name}`);
    process.exit(2);
  }
  return value;
}

async function queryD1(sql, params = []) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ sql, params }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`D1 query HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  const body = await response.json();
  if (body.success === false) {
    const errs = (body.errors ?? []).map((e) => e.message).join("; ");
    throw new Error(`D1 query failed: ${errs || "unknown error"}`);
  }
  const first = body.result?.[0];
  return first?.results ?? [];
}

// D1 caps SQL statement length and placeholder count; 250 IN-list binds are
// fine in one statement but we chunk at 100 to stay well under the limit.
const IN_CHUNK = 100;

function placeholders(n) {
  return Array.from({ length: n }, () => "?").join(",");
}

async function fetchMotions() {
  return queryD1(
    `SELECT id, nummer, soort, titel, citeertitel, onderwerp, status,
            behandelstatus, vergaderjaar, gestart_op, gewijzigd_op, afgedaan,
            kabinetsappreciatie, document_nummer
       FROM motions
      WHERE verwijderd = 0
      ORDER BY gewijzigd_op DESC
      LIMIT ${TOP}`,
  );
}

async function fetchVotes(motionIds) {
  if (motionIds.length === 0) return [];
  const out = [];
  for (let i = 0; i < motionIds.length; i += IN_CHUNK) {
    const group = motionIds.slice(i, i + IN_CHUNK);
    const rows = await queryD1(
      `SELECT besluit_id, motion_id, agendapunt_id, besluit_soort,
              stemming_soort, besluit_tekst, opmerking, status,
              voor, tegen, niet_deelgenomen, overig, total,
              zetels_voor, zetels_tegen, zetels_niet_deelgenomen, zetels_overig
         FROM votes
        WHERE verwijderd = 0
          AND motion_id IN (${placeholders(group.length)})
          AND besluit_soort LIKE 'Stemmen%'`,
      group,
    );
    out.push(...rows);
  }
  return out;
}

async function fetchFactions(voteIds) {
  if (voteIds.length === 0) return [];
  const out = [];
  for (let i = 0; i < voteIds.length; i += IN_CHUNK) {
    const group = voteIds.slice(i, i + IN_CHUNK);
    const rows = await queryD1(
      `SELECT vote_id, fractie_id, fractie_naam, zetels, stem, vergissing,
              persoons, verdeling_voor, verdeling_tegen,
              verdeling_niet_deelgenomen, verdeling_overig
         FROM factions_per_vote
        WHERE vote_id IN (${placeholders(group.length)})`,
      group,
    );
    out.push(...rows);
  }
  return out;
}

// Match fetch-recent-moties.mjs: a Meerdere/split faction row with the four
// verdeling_* columns set becomes { voor, tegen, nietDeelgenomen, overig };
// a show-of-hands row with all four NULL becomes null.
function buildVerdeling(row) {
  if (
    row.verdeling_voor === null &&
    row.verdeling_tegen === null &&
    row.verdeling_niet_deelgenomen === null &&
    row.verdeling_overig === null
  ) {
    return null;
  }
  return {
    voor: row.verdeling_voor ?? 0,
    tegen: row.verdeling_tegen ?? 0,
    nietDeelgenomen: row.verdeling_niet_deelgenomen ?? 0,
    overig: row.verdeling_overig ?? 0,
  };
}

function buildFractie(row) {
  return {
    id: row.fractie_id,
    naam: row.fractie_naam,
    zetels: row.zetels,
    stem: row.stem,
    vergissing: row.vergissing === 1,
    persoons: row.persoons === 1,
    verdeling: buildVerdeling(row),
  };
}

function buildStemming(vote, fractiesForVote) {
  return {
    besluitId: vote.besluit_id,
    agendapuntId: vote.agendapunt_id ?? "",
    besluitSoort: vote.besluit_soort ?? "",
    stemmingSoort: vote.stemming_soort ?? "",
    besluitTekst: vote.besluit_tekst ?? "",
    opmerking: vote.opmerking ?? "",
    status: vote.status ?? "",
    voor: vote.voor,
    tegen: vote.tegen,
    nietDeelgenomen: vote.niet_deelgenomen,
    overig: vote.overig,
    total: vote.total,
    zetelsVoor: vote.zetels_voor,
    zetelsTegen: vote.zetels_tegen,
    zetelsNietDeelgenomen: vote.zetels_niet_deelgenomen,
    zetelsOverig: vote.zetels_overig,
    fracties: fractiesForVote.map(buildFractie),
  };
}

function buildItem(motion, votesForMotion, factionsByVote) {
  // Mirror fetch-recent-moties.mjs: sort stemmingen by besluitSoort then
  // besluitId so the output is stable across runs.
  const stemmingen = votesForMotion
    .map((v) => buildStemming(v, factionsByVote.get(v.besluit_id) ?? []))
    .sort(
      (a, b) =>
        a.besluitSoort.localeCompare(b.besluitSoort, "nl-NL") ||
        a.besluitId.localeCompare(b.besluitId),
    );

  const nummer = motion.nummer ?? "";
  const did = motion.document_nummer ?? "";
  return {
    id: motion.id,
    nummer,
    soort: motion.soort,
    titel: motion.titel,
    citeertitel: motion.citeertitel,
    onderwerp: motion.onderwerp,
    status: motion.status,
    behandelstatus: motion.behandelstatus,
    vergaderjaar: motion.vergaderjaar,
    gestartOp: motion.gestart_op,
    gewijzigdOp: motion.gewijzigd_op,
    afgedaan: motion.afgedaan === 1,
    kabinetsappreciatie: motion.kabinetsappreciatie,
    stemmingen,
    // PascalCase matches the OData shape fetch-recent-moties.mjs writes
    // to recent-moties.json, which check-ui.mjs and the Astro pages
    // consume as `item.document?.DocumentNummer`. The other Document
    // fields (Id, Soort, Titel, Datum, ContentType, ContentLength) were
    // in the raw_json blob dropped by 0005 and are not stored
    // relationally, so they are omitted here; no site code reads them.
    document: did ? { DocumentNummer: did } : {},
    url: nummer && did
      ? `https://www.tweedekamer.nl/kamerstukken/moties/detail?id=${nummer}&did=${did}`
      : "",
  };
}

// --- Main ---

const motions = await fetchMotions();

if (motions.length === 0) {
  console.error("D1 returned 0 motions; refusing to overwrite the snapshot with nothing");
  process.exit(3);
}

const motionIds = motions.map((m) => m.id);
const votes = await fetchVotes(motionIds);
const voteIds = votes.map((v) => v.besluit_id);
const factions = await fetchFactions(voteIds);

const votesByMotion = new Map();
for (const v of votes) {
  let list = votesByMotion.get(v.motion_id);
  if (!list) {
    list = [];
    votesByMotion.set(v.motion_id, list);
  }
  list.push(v);
}

const factionsByVote = new Map();
for (const f of factions) {
  let list = factionsByVote.get(f.vote_id);
  if (!list) {
    list = [];
    factionsByVote.set(f.vote_id, list);
  }
  list.push(f);
}
// Match the ordering upsert.ts uses (sorted by zetels desc, then naam nl-NL).
// factions_per_vote has no ordinal, so we sort client-side to keep the
// output stable.
for (const list of factionsByVote.values()) {
  list.sort(
    (a, b) =>
      b.zetels - a.zetels || a.fractie_naam.localeCompare(b.fractie_naam, "nl-NL"),
  );
}

const [{ total: totalInD1 } = { total: motions.length }] = await queryD1(
  "SELECT COUNT(*) AS total FROM motions WHERE verwijderd = 0",
);

const items = motions.map((m) =>
  buildItem(m, votesByMotion.get(m.id) ?? [], factionsByVote),
);
const watermark = motions[0].gewijzigd_op;

const snapshot = {
  fetchedAt: new Date().toISOString(),
  source: base,
  filter: "Soort eq 'Motie'",
  orderby: "GewijzigdOp desc",
  top: TOP,
  scope: "250 Moties ordered by GewijzigdOp desc; direct Besluit/Stemming",
  count: Number(totalInD1) || items.length,
  items,
};

const json = `${JSON.stringify(snapshot, null, 2)}\n`;
const checksum = crypto.createHash("sha256").update(json).digest("hex");
const decisionCount = items.reduce((sum, item) => sum + item.stemmingen.length, 0);
const fractieRowCount = items.reduce(
  (sum, item) =>
    sum + item.stemmingen.reduce((rows, decision) => rows + decision.fracties.length, 0),
  0,
);

fs.writeFileSync(dataPath, json, "utf8");

const manifest = {
  version: 1,
  generatedBy: "scripts/export-d1-snapshot.mjs",
  fetchedAt: snapshot.fetchedAt,
  source: snapshot.source,
  filter: snapshot.filter,
  orderby: snapshot.orderby,
  top: snapshot.top,
  scope: snapshot.scope,
  sourceCount: snapshot.count,
  itemCount: items.length,
  decisionCount,
  fractieRowCount,
  checksum,
  checksumAlgorithm: "sha256",
  checksumTarget: "src/data/recent-changes.json",
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`Wrote ${items.length} items to ${path.relative(repoRoot, dataPath)}`);
console.log(`Wrote manifest to ${path.relative(repoRoot, manifestPath)}`);
console.log(`Items with decisions: ${items.filter((item) => item.stemmingen.length > 0).length}`);
console.log(`Decisions: ${decisionCount}`);
console.log(`Fractie/vote rows: ${fractieRowCount}`);
console.log(`Snapshot checksum (sha256): ${checksum}`);
// Machine-readable line the workflow greps for and sets as the next
// PIPELINE_WATERMARK repo variable.
console.log(`watermark=${watermark}`);
