import { lstat, readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Settings } from "../config/types.ts";
import { git } from "./git.ts";
import { hider, type Hidden } from "./hide.ts";

export type Files = {
  /** Every file of the project with its size */
  sizes: Map<string, number>;
  tracked: boolean;
  /** The text of a file, or null when it is not text. Files of secrets are never read, and keys in other files are hidden. */
  text: (path: string) => Promise<string | null>;
  /** The keys that were hidden in a file */
  hidden: (path: string) => Promise<Hidden[]>;
  isSecret: (path: string) => boolean;
};

async function walk(root: string, skip: Set<string>, under = ""): Promise<string[]> {
  const entries = await readdir(join(root, under), { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries.map(async (entry) => {
      const path = under ? `${under}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return skip.has(entry.name) ? [] : walk(root, skip, path);
      return entry.isFile() ? [path] : [];
    }),
  );
  return found.flat();
}

export async function readFiles(root: string, { files: rules, secrets }: Settings): Promise<Files> {
  const skip = new Set(rules.skipFolders);
  const secret = rules.secretNames.map((one) => new RegExp(one, "i"));
  const open = rules.secretExceptions.map((one) => new RegExp(one, "i"));
  const isSecret = (path: string) => {
    const name = basename(path);
    return secret.some((one) => one.test(name)) && !open.some((one) => one.test(name));
  };
  // What Git ignores is not a part of the project
  const listed = await git(["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  // Nothing listed: the folder is itself ignored by a repository around it
  const names = listed ? [...new Set(listed.split("\0").filter(Boolean))] : await walk(root, skip);
  const sizes = new Map<string, number>();
  await Promise.all(
    names
      .filter((name) => !name.split("/").some((part) => skip.has(part)))
      .map(async (name) => {
        // A link could lead out of the project, so links are not followed
        const found = await lstat(join(root, name)).catch(() => null);
        if (found?.isFile()) sizes.set(name, found.size);
      }),
  );
  const hide = hider(secrets);
  const known = new Map<string, Promise<string | null>>();
  // The only place where the text of the project is read: a key gets no further than this
  const load = async (path: string) => {
    if (!sizes.has(path) || isSecret(path)) return null;
    const bytes = await readFile(join(root, path)).catch(() => null);
    return bytes === null || bytes.includes(0) ? null : hide(bytes.toString("utf8"));
  };
  const text = (path: string) => {
    if (!known.has(path)) known.set(path, load(path).then((found) => found?.text ?? null));
    return known.get(path) as Promise<string | null>;
  };
  const hidden = async (path: string) =>
    (sizes.get(path) ?? 0) > secrets.maxFileMb * 1024 * 1024 ? [] : ((await load(path))?.hidden ?? []);
  return { sizes: new Map([...sizes].sort(([a], [b]) => (a < b ? -1 : 1))), tracked: Boolean(listed), text, hidden, isSecret };
}
