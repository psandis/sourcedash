import { type Finding, type Messages, SEVERITIES, type Settings, type Severity } from "../config/types.ts";
import type { Files } from "../source/files.ts";
import { fill } from "../text/fill.ts";
import type { Make } from "./finding.ts";
import { type Library, lockedLibraries } from "./locks.ts";
import type { Manifest } from "./project.ts";

type Range = { events?: { introduced?: string; fixed?: string }[] };
type Vulnerability = {
  id: string;
  summary?: string;
  withdrawn?: string;
  database_specific?: { severity?: string };
  affected?: { package?: { name?: string }; ranges?: Range[] }[];
};
type Send = typeof fetch;

const BATCH = 500;
const WORDS: Record<string, Severity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "medium", MEDIUM: "medium", LOW: "low" };

const parts = (version: string) => version.replace(/^[^\d]*/, "").split(/[-+]/)[0].split(".").map((part) => Number.parseInt(part, 10) || 0);
export function compareVersions(a: string, b: string): number {
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

async function inTurns<In, Out>(items: In[], atOnce: number, work: (item: In) => Promise<Out>): Promise<Out[]> {
  const results: Out[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const at = next++;
      results[at] = await work(items[at]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  return results;
}

async function get<T>(send: Send, address: string, seconds: number, body?: unknown): Promise<T> {
  const signal = AbortSignal.timeout(seconds * 1000);
  const response = await send(address, body ? { method: "POST", body: JSON.stringify(body), signal } : { signal });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** The first version after this one that has the fault corrected */
function fixedIn(fault: Vulnerability, { name, version }: Library): string | null {
  const fixes = (fault.affected ?? [])
    .filter((one) => one.package?.name === name)
    .flatMap((one) => one.ranges ?? [])
    .flatMap((range) => range.events ?? [])
    .flatMap((event) => event.fixed ?? [])
    .filter((fixed) => compareVersions(fixed, version) > 0)
    .sort(compareVersions);
  return fixes[0] ?? null;
}

async function vulnerable(libraries: Library[], rules: Settings["libraries"], messages: Messages, make: Make, send: Send) {
  const hits: { library: Library; ids: string[] }[] = [];
  for (let at = 0; at < libraries.length; at += BATCH) {
    const batch = libraries.slice(at, at + BATCH);
    const queries = batch.map(({ name, version, ecosystem }) => ({ package: { name, ecosystem }, version }));
    const reply = await get<{ results: { vulns?: { id: string }[] }[] }>(send, `${rules.service}/querybatch`, rules.timeoutSeconds, { queries });
    reply.results.forEach(({ vulns }, i) => vulns?.length && hits.push({ library: batch[i], ids: vulns.map(({ id }) => id) }));
  }
  const ids = [...new Set(hits.flatMap((hit) => hit.ids))];
  const details = await inTurns(ids, rules.atOnce, (id) =>
    get<Vulnerability>(send, `${rules.service}/vulns/${encodeURIComponent(id)}`, rules.timeoutSeconds),
  );
  const byId = new Map(details.map((one) => [one.id, one]));

  return hits.flatMap(({ library, ids: own }) => {
    const rank = (one: Vulnerability) => SEVERITIES.indexOf(severityOf(one));
    const faults = own.flatMap((id) => byId.get(id) ?? []).filter((one) => !one.withdrawn).sort((a, b) => rank(a) - rank(b));
    if (faults.length === 0) return [];
    const fixes = faults.map((one) => fixedIn(one, library));
    const version = fixes.every((one) => one !== null) ? (fixes as string[]).sort(compareVersions).at(-1) : undefined;
    const values = {
      name: library.name,
      version: library.version,
      count: faults.length,
      word: faults.length === 1 ? messages.vulnerability : messages.vulnerabilities,
      scope: library.development ? messages.development : "",
      summary: faults[0].summary ?? "",
      id: faults[0].id,
      advice: version ? fill(messages.updateTo, { version }) : messages.noUpdate,
    };
    const facts = { name: library.name, version: library.version, count: faults.length, fixed: version ?? null, development: library.development };
    return [{ ...make("vulnerable", values, { subject: `${library.name}@${library.version}`, severity: severityOf(faults[0]) }), library: facts }];
  });
}

// A package that is itself malicious has no grade of its own
const severityOf = (one: Vulnerability): Severity =>
  one.id.startsWith("MAL-") ? "critical" : (WORDS[one.database_specific?.severity?.toUpperCase() ?? ""] ?? "medium");

async function behind(files: Files, locked: Library[], rules: Settings["libraries"], messages: Messages, make: Make, send: Send) {
  let manifest: Manifest;
  try {
    manifest = JSON.parse((await files.text("package.json")) ?? "{}") as Manifest;
  } catch {
    return [];
  }
  const direct = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  const late = await inTurns(direct, rules.atOnce, async (name) => {
    const versions = locked.filter((one) => one.name === name && one.ecosystem === "npm").map((one) => one.version);
    const current = versions.sort(compareVersions).at(-1);
    if (!current) return [];
    const path = name.replace("/", "%2f");
    const newest = await get<{ version: string }>(send, `${rules.registry}/${path}/latest`, rules.timeoutSeconds).catch(() => null);
    return newest && parts(newest.version)[0] > parts(current)[0] ? [fill(messages.behindOne, { name, current, latest: newest.version })] : [];
  });
  const names = late.flat();
  const shown = names.slice(0, rules.behindShown).join("; ");
  return names.length > 0 ? [make("behind", { count: names.length, names: shown })] : [];
}

/** Known faults and old versions. Only names and versions of libraries are sent. */
export async function checkLibraries(
  files: Files,
  { libraries: rules, checks }: Settings,
  messages: Messages,
  make: Make,
  tell: (line: string) => void,
  send: Send = fetch,
): Promise<Finding[]> {
  const locked = await lockedLibraries(files, new RegExp(checks.testFiles));
  if (locked.length === 0) return [];
  tell(fill(messages.asking, { count: locked.length, service: new URL(rules.service).host }));
  const [faults, late] = await Promise.all([
    vulnerable(locked, rules, messages, make, send),
    behind(files, locked, rules, messages, make, send),
  ]);
  return [...faults, ...late];
}
