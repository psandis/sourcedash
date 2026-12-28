import { basename } from "node:path";
import type { Files } from "../source/files.ts";

export type Library = { name: string; version: string; ecosystem: string; development: boolean };

type PackageLock = { packages?: Record<string, { name?: string; version?: string; dev?: boolean; link?: boolean }> };

const fromPackageLock = (text: string): Library[] =>
  Object.entries((JSON.parse(text) as PackageLock).packages ?? {}).flatMap(([path, { name, version, dev, link }]) => {
    const at = path.lastIndexOf("node_modules/");
    if (at < 0 || link || !version) return [];
    return [{ name: name ?? path.slice(at + "node_modules/".length), version, ecosystem: "npm", development: dev === true }];
  });

// Only the names in the part called packages: '@scope/name@1.2.3': or name@1.2.3:
const fromPnpmLock = (text: string): Library[] => {
  const part = /^packages:\n([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(text)?.[1] ?? "";
  return [...part.matchAll(/^ {2}'?\/?(@?[^@\s']+)@(\d[^():\s']*)[^\n]*:\s*$/gm)].map(([, name, version]) => ({
    name,
    version,
    ecosystem: "npm",
    development: false,
  }));
};

// poetry.lock, uv.lock and Cargo.lock have the same form
const fromTomlLock = (ecosystem: string) => (text: string): Library[] =>
  text
    .split(/^\[\[package\]\]\s*$/m)
    .slice(1)
    .flatMap((part) => {
      const name = /^name = "([^"]+)"/m.exec(part)?.[1];
      const version = /^version = "([^"]+)"/m.exec(part)?.[1];
      // What the project makes itself has no place it comes from
      const own = /^source = \{ (editable|virtual|directory)/m.test(part) || (ecosystem === "crates.io" && !/^source = /m.test(part));
      return name && version && !own ? [{ name, version, ecosystem, development: false }] : [];
    });

const fromRequirements = (text: string): Library[] =>
  [...text.matchAll(/^([A-Za-z0-9._-]+)(?:\[[^\]]*\])?==([A-Za-z0-9.!+_-]+)/gm)].map(([, name, version]) => ({
    name,
    version,
    ecosystem: "PyPI",
    development: false,
  }));

const READERS: [RegExp, (text: string) => Library[]][] = [
  [/^(package-lock|npm-shrinkwrap)\.json$/, fromPackageLock],
  [/^pnpm-lock\.yaml$/, fromPnpmLock],
  [/^(poetry|uv)\.lock$/, fromTomlLock("PyPI")],
  [/^Cargo\.lock$/, fromTomlLock("crates.io")],
  [/^requirements[^/]*\.txt$/, fromRequirements],
];

/** The libraries that the project's lock files name, each version once */
export async function lockedLibraries(files: Files, isTest: RegExp): Promise<Library[]> {
  const found = new Map<string, Library>();
  for (const path of files.sizes.keys()) {
    // Examples among the tests are not what the project uses
    if (isTest.test(path)) continue;
    const reader = READERS.find(([name]) => name.test(basename(path)))?.[1];
    const text = reader ? await files.text(path) : null;
    if (!reader || text === null) continue;
    let libraries: Library[] = [];
    try {
      libraries = reader(text);
    } catch {
      continue;
    }
    for (const one of libraries) {
      const key = `${one.ecosystem}:${one.name}@${one.version}`;
      const before = found.get(key);
      found.set(key, before ? { ...one, development: before.development && one.development } : one);
    }
  }
  return [...found.values()];
}
