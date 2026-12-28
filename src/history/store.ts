import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Finding } from "../config/types.ts";

/** form: the shape of the file. A scan of another shape is not compared. */
export type Scan = {
  form: 2;
  name: string;
  when: string;
  files: number;
  model: string | null;
  librariesChecked: boolean;
  findings: Finding[];
  leftOut: string[];
};

/** Found by asking the services about the libraries */
export const aboutLibraries = (one: Finding): boolean => /^(vulnerable|behind):/.test(one.key);

const stamp = (when: string) => when.replace(/[:.]/g, "-");
const scansOf = (store: string, place: string[]) => join(store, "scans", ...place);

/** What was known before. A scan without a model or without libraries does not make the earlier ones forgotten. */
export async function lastScan(store: string, place: string[]): Promise<Scan | null> {
  const folder = scansOf(store, place);
  const names = (await readdir(folder).catch(() => [])).filter((one) => /^\d{4}-\d\d-\d\dT/.test(one)).sort().reverse();
  let known: Scan | null = null;
  for (const name of names) {
    const scan = await readScan(join(folder, name, "report.json"));
    if (scan) known = known ? complete(known, scan) : scan;
    if (known?.model && known.librariesChecked) break;
  }
  return known;
}

// Null: not a whole scan, or one made by an older version
async function readScan(path: string): Promise<Scan | null> {
  try {
    const scan = JSON.parse(await readFile(path, "utf8")) as Scan;
    return scan.form === 2 ? scan : null;
  } catch {
    return null;
  }
}

/** Adds from an earlier scan the kinds of findings that the later one did not look for */
function complete(later: Scan, earlier: Scan): Scan {
  const added = earlier.findings.filter((one) =>
    one.by === "model" ? !later.model : aboutLibraries(one) && !later.librariesChecked,
  );
  return {
    ...later,
    model: later.model ?? earlier.model,
    librariesChecked: later.librariesChecked || earlier.librariesChecked,
    findings: [...later.findings, ...added],
  };
}

export async function saveScan(store: string, place: string[], scan: Scan, report: string): Promise<string> {
  const folder = join(scansOf(store, place), stamp(scan.when));
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "report.json"), `${JSON.stringify(scan, null, 2)}\n`);
  const path = join(folder, "report.md");
  await writeFile(path, report);
  return path;
}
