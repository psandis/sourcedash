import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isSafe } from "../model/model.ts";
import { fill } from "../text/fill.ts";
import { type Config, KEYS, type Own, readKeys, readOwn } from "./load.ts";

function change({ store, messages }: Config, edit: (own: Own) => void): void {
  const own = readOwn(store, messages);
  edit(own);
  mkdirSync(store, { recursive: true });
  writeFileSync(join(store, "settings.json"), `${JSON.stringify(own, null, 2)}\n`);
}

/** The model that --ai uses from now on */
export const saveStart = (config: Config, start: string): void => change(config, (own) => void (own.start = start));

/** Adds a service that has the same interface as OpenAI */
export function addService(config: Config, id: string, url: string, name?: string): void {
  const { messages, models } = config;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(fill(messages.nameBad, { id }));
  if (Object.hasOwn(models.models, id)) throw new Error(fill(messages.nameTaken, { id }));
  if (!isSafe(url)) throw new Error(messages.addressBad);
  change(config, (own) => {
    own.models = { ...own.models, [id]: { url: url.replace(/\/+$/, ""), ...(name && { name }) } };
  });
}

/** Keeps a key in a file that only the person can read. Gives the path of the file. */
export function saveKey(config: Config, id: string, key: string): string {
  const { store, messages, models } = config;
  if (!/^[\w.+/=:~-]{8,}$/.test(key)) throw new Error(messages.keyBad);
  const variable = models.models[id].keyVariable ?? `${id.toUpperCase().replaceAll("-", "_")}_API_KEY`;
  // A service of the person's own learns here that it has a key
  if (!models.models[id].keyVariable) change(config, (own) => void (own.models = { ...own.models, [id]: { ...own.models?.[id], keyVariable: variable } }));
  const keys = { ...readKeys(store), [variable]: key };
  const path = join(store, KEYS);
  mkdirSync(store, { recursive: true });
  writeFileSync(path, Object.entries(keys).map(([name, value]) => `${name}="${value}"\n`).join(""), { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}
