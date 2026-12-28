import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { fill } from "../text/fill.ts";
import type { FindingTexts, Messages, ModelRules, Settings } from "./types.ts";

const data = join(import.meta.dirname, "..", "..", "data");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(data, name), "utf8")) as T;

export type Config = { settings: Settings; models: ModelRules; texts: FindingTexts; messages: Messages; store: string; env: Record<string, string | undefined> };

export type Own = { start?: string; models?: ModelRules["models"]; maxCharacters?: number };
const OWN = new Set(["start", "models", "maxCharacters"]);

/** What the person has set in settings.json */
export function readOwn(store: string, messages: Messages): Own {
  const path = join(store, "settings.json");
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Own;
  } catch {
    throw new Error(fill(messages.settingsBroken, { path }));
  }
}

export const KEYS = "keys.env";
export const readKeys = (store: string): Record<string, string | undefined> => {
  const path = join(store, KEYS);
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
};

/** The defaults, and what the person has set in settings.json in their own store */
export function loadConfig(home: string = homedir(), env: Config["env"] = process.env): Config {
  const settings = read<Settings>("settings.json");
  const models = read<ModelRules>("models.json");
  const messages = read<Messages>("messages.json");
  // An empty variable is the same as none
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value));
  const store = join(home, settings.store);
  const path = join(store, "settings.json");
  if (existsSync(path)) {
    const own = readOwn(store, messages);
    for (const name of Object.keys(own)) if (!OWN.has(name)) throw new Error(fill(messages.settingsUnknown, { path, name }));
    for (const [id, model] of Object.entries(own.models ?? {})) models.models[id] = { ...models.models[id], ...model };
    if (own.start) models.start = own.start;
    if (own.maxCharacters) settings.review.maxCharacters = own.maxCharacters;
  }
  return { settings, models, texts: read<FindingTexts>("findings.json"), messages, store, env: { ...readKeys(store), ...given } };
}

export const version = (): string =>
  (JSON.parse(readFileSync(join(data, "..", "package.json"), "utf8")) as { version: string }).version;
