-- The 0005 drop of motions.raw_json and votes.raw_json was correct for the
-- 5 GB storage cap but left scripts/export-d1-snapshot.mjs unable to
-- reconstruct recent-changes.json, which relied on the raw OData Zaak for
-- the motion's DocumentNummer (used to build the kamerstukken URL) and on
-- the per-faction verdeling numbers written under a hoofdelijke stemming.
--
-- This migration adds a persistent column for the first and turns on the
-- four verdeling_* columns migration 0002 reserved for the second. Ingest
-- starts writing both on the next delta cycle after deploy. Historical
-- rows written before this migration keep NULL for all five columns; the
-- export script must treat NULL document_nummer as "no URL" and NULL
-- verdeling as "show of hands" (matching the pre-0005 behaviour).
--
-- factions_per_vote.verdeling_voor/tegen/niet_deelgenomen/overig already
-- exist from 0002; no schema change is needed for them here.

ALTER TABLE motions ADD COLUMN document_nummer TEXT;
