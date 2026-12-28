import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { Messages } from "../config/types.ts";
import { fill } from "../text/fill.ts";
import { git } from "./git.ts";

/** place: under which name its scans are kept */
export type Source = { folder: string; name: string; place: string[]; close: () => Promise<void> };

const ADDRESS = /^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/;
const looksRemote = (target: string) => /^[a-z+]+:\/\/|^[^/\s]+@[^/\s]+:/i.test(target);

export async function openSource(target: string, messages: Messages, tell: (line: string) => void): Promise<Source> {
  if (!looksRemote(target)) {
    const folder = resolve(target);
    const found = await stat(folder).catch(() => null);
    if (!found?.isDirectory()) throw new Error(fill(messages.notFolder, { path: folder }));
    // Two folders of the same name in different places are not mixed up
    const place = ["local", ...folder.split(/[/\\:]+/).filter(Boolean)];
    return { folder, name: basename(folder), place, close: async () => {} };
  }
  const [, owner, repo] = ADDRESS.exec(target) ?? [];
  if (!owner || !repo || /^\.+$/.test(repo)) throw new Error(fill(messages.notGitHub, { address: target }));
  if ((await git(["--version"])) === null) throw new Error(messages.noGit);
  tell(fill(messages.cloning, { address: target }));
  const parent = await mkdtemp(join(tmpdir(), "sourcedash-"));
  const close = () => rm(parent, { recursive: true, force: true });
  const folder = join(parent, repo);
  const done = await git(["clone", "--quiet", "--depth", "1", "--no-recurse-submodules", "--", target, folder]);
  if (done === null) {
    await close();
    throw new Error(fill(messages.cloneFailed, { address: target }));
  }
  return { folder, name: `${owner}/${repo}`, place: ["github", owner, repo], close };
}
