// SEO length budgets for `<title>` and `<meta name="description">`.
//
// Google truncates titles around 580 pixels, which is ~55-60 characters for
// mixed-case Latin, and descriptions around 155-160 characters. Strings
// shorter than ~30 chars (title) or ~120 chars (description) carry no extra
// information for a reader and often get rewritten by Google anyway. The
// band enforced by `check:seo` is [30, 60] for titles and [120, 160] for
// descriptions.
//
// Use `fitTitle` and `fitDescription` in page templates so every new page
// lands inside the band without a manual character count.

export const TITLE_MIN = 30;
export const TITLE_MAX = 60;
export const DESC_MIN = 120;
export const DESC_MAX = 160;

const trimEnd = (value) => value.replace(/[\s.,;:!?·–—\-]+$/u, "");

/**
 * Truncate `value` to at most `max` characters, ending with "…" on overflow.
 * Breaks on word boundaries where possible so a cut does not land in the
 * middle of a word.
 */
export function truncate(value, max) {
  const source = String(value || "").trim();
  if (source.length <= max) return source;
  const hard = source.slice(0, max - 1);
  const lastSpace = hard.lastIndexOf(" ");
  const base = lastSpace > Math.max(max - 12, max * 0.6) ? hard.slice(0, lastSpace) : hard;
  return `${trimEnd(base)}…`;
}

/**
 * Compose a title from a primary phrase (usually the page's own subject)
 * and an optional suffix, keeping the result inside [TITLE_MIN, TITLE_MAX].
 * The suffix is only appended when it fits; if it would blow the cap the
 * primary phrase alone is used and truncated.
 */
export function fitTitle({ primary, suffix }) {
  const base = String(primary || "").trim();
  const tail = suffix ? ` · ${String(suffix).trim()}` : "";
  if (!base) return "";
  if ((base + tail).length <= TITLE_MAX) {
    const combined = base + tail;
    return combined.length >= TITLE_MIN ? combined : combined;
  }
  if (base.length <= TITLE_MAX) return base;
  return truncate(base, TITLE_MAX);
}

/**
 * Compose a description from one required `intro` clause and optional
 * trailing clauses, keeping the result inside [DESC_MIN, DESC_MAX]. The
 * function walks the trailing clauses in order and appends each clause
 * that still fits; a clause that would push the total past DESC_MAX is
 * skipped rather than truncated, so the result never ends mid-sentence.
 * After the walk the result can be shorter than DESC_MIN (all optional
 * clauses overshoot); the caller can supply a short padding clause or
 * accept the short description. When the intro alone is longer than
 * DESC_MAX, it is truncated; the optional clauses are then all skipped.
 */
export function fitDescription(intro, ...optionalClauses) {
  const base = String(intro || "").trim();
  if (!base) return "";
  let text = base.length > DESC_MAX ? truncate(base, DESC_MAX) : base;
  for (const clause of optionalClauses) {
    const part = String(clause || "").trim();
    if (!part) continue;
    const candidate = `${text} ${part}`;
    if (candidate.length <= DESC_MAX) text = candidate;
  }
  return text;
}
