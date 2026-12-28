import type { Finding } from "../config/types.ts";
import type { Files } from "../source/files.ts";
import { flat } from "../text/fill.ts";
import { aboutLibraries, type Scan } from "./store.ts";

/** unconfirmed: the model did not repeat it, but the code that it was about is as before */
export type Changes = { added: Finding[]; still: Finding[]; gone: Finding[]; unconfirmed: Finding[] };

// A model words the same thing in another way each time, so its findings are matched by the code
const same = (a: Finding, b: Finding): boolean => {
  if (a.key === b.key) return true;
  if (a.by !== "model" || b.by !== "model" || a.file !== b.file || !a.quote || !b.quote) return false;
  return a.quote.includes(b.quote) || b.quote.includes(a.quote);
};

export async function compareScans(before: Scan, now: Scan, files: Files): Promise<Changes> {
  const changes: Changes = { added: [], still: [], gone: [], unconfirmed: [] };
  // What one of the two did not look at is neither new nor gone
  const looked = (scan: Scan, one: Finding) => (one.by === "model" ? scan.model !== null : !aboutLibraries(one) || scan.librariesChecked);
  for (const one of now.findings.filter((found) => looked(before, found))) {
    (before.findings.some((old) => same(old, one)) ? changes.still : changes.added).push(one);
  }
  for (const old of before.findings.filter((found) => looked(now, found))) {
    if (now.findings.some((one) => same(old, one))) continue;
    const text = old.by === "model" && old.file ? await files.text(old.file) : null;
    (text !== null && flat(text).includes(old.quote ?? "") ? changes.unconfirmed : changes.gone).push(old);
  }
  return changes;
}
