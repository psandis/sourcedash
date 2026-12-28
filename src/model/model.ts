import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { Messages, ModelRules, ModelSettings } from "../config/types.ts";
import { fill } from "../text/fill.ts";

export type Ask = (instructions: string, prompt: string) => Promise<string>;
export type Model = {
  id: string;
  service: string;
  label: string;
  ready: boolean;
  /** The code stays on this computer */
  here: boolean;
  receiver: string;
  needs?: string;
  maxCharacters?: number;
  ask: Ask;
};
export type World = { send: typeof fetch; env: Record<string, string | undefined>; run: typeof spawn };
type Known = ModelSettings & { name: string; url: string };
type Way = (model: Known, key: string, rules: ModelRules, messages: Messages, world: World) => Ask;

const HERE = new Set(["localhost", "127.0.0.1"]);
const bearer = (key: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {});

async function post<T>(address: string, headers: Record<string, string>, body: object, model: Known, rules: ModelRules, world: World): Promise<T> {
  const response = await world.send(address, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    // A redirect could carry the key and the code somewhere else
    redirect: "error",
    signal: AbortSignal.timeout(rules.timeoutSeconds * 1000),
    body: JSON.stringify({ ...model.request, model: model.name, ...body }),
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

const ways: Record<string, Way> = {
  // Claude Code with the person's own sign in. It gets no tools, and an empty place to run in.
  claudeCode: (model, _key, rules, messages, { run }) => (instructions, prompt) =>
    new Promise((done, failed) => {
      const { command, arguments: first } = rules.claudeCode;
      const given = [...first, "--model", model.name, "--system-prompt", instructions];
      const child = run(command, given, { cwd: tmpdir(), timeout: rules.timeoutSeconds * 1000, stdio: ["pipe", "pipe", "ignore"] });
      const heard: Buffer[] = [];
      const fail = () => failed(new Error(fill(messages.commandFailed, { command })));
      child.stdout?.on("data", (part: Buffer) => heard.push(part));
      child.on("error", fail);
      child.on("close", (code) => (code === 0 ? done(Buffer.concat(heard).toString("utf8")) : fail()));
      child.stdin?.on("error", () => {});
      child.stdin?.end(prompt);
    }),

  anthropic: (model, key, rules, _messages, world) => async (instructions, prompt) => {
    const { version, maxTokens } = rules.anthropic;
    const body = { max_tokens: maxTokens, system: instructions, messages: [{ role: "user", content: prompt }] };
    const headers = { "x-api-key": key, "anthropic-version": version };
    const reply = await post<{ content: { type: string; text?: string }[] }>(`${model.url}/messages`, headers, body, model, rules, world);
    return reply.content.map((part) => (part.type === "text" ? (part.text ?? "") : "")).join("");
  },

  // The interface that OpenAI offers, also offered by others and by runners on one's own computer
  compatible: (model, key, rules, _messages, world) => async (instructions, prompt) => {
    const messages = [
      { role: "system", content: instructions },
      { role: "user", content: prompt },
    ];
    type Reply = { choices?: { message?: { content?: string } }[] };
    const reply = await post<Reply>(`${model.url}/chat/completions`, bearer(key), { messages }, model, rules, world);
    return reply.choices?.[0]?.message?.content ?? "";
  },
};

/** An address that code may be sent to: nobody on the way can read it */
export const isSafe = (url: string): boolean => {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" || (protocol === "http:" && HERE.has(hostname));
};

const commandWorks = ({ claudeCode, findSeconds }: ModelRules, { run }: World): Promise<boolean> =>
  new Promise((done) => {
    const child = run(claudeCode.command, claudeCode.check, { cwd: tmpdir(), timeout: findSeconds * 1000, stdio: "ignore" });
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0));
  });

async function namesAt(url: string, key: string, seconds: number, send: typeof fetch): Promise<string[] | null> {
  try {
    const response = await send(`${url}/models`, { headers: bearer(key), redirect: "error", signal: AbortSignal.timeout(seconds * 1000) });
    if (!response.ok) return null;
    return (((await response.json()) as { data?: { id: string }[] }).data ?? []).map(({ id }) => id);
  } catch {
    return null;
  }
}

/** Which models can be used now, and which not. The ready ones first. */
export async function findModels(rules: ModelRules, messages: Messages, world: World = { send: fetch, env: process.env, run: spawn }): Promise<Model[]> {
  const found = await Promise.all(
    Object.entries(rules.models).map(async ([id, given]): Promise<Model[]> => {
      const { title = id, way = "compatible", url = "", keyVariable = "" } = given;
      if (!Object.hasOwn(ways, way)) throw new Error(fill(messages.noWay, { id, name: way, ways: Object.keys(ways).join(", ") }));
      if (way !== "claudeCode" && !URL.canParse(url)) throw new Error(fill(messages.modelUnset, { id }));
      const address = url ? new URL(url) : null;
      const local = HERE.has(address?.hostname ?? "");
      if (url && !isSafe(url)) throw new Error(fill(messages.addressUnsafe, { id }));
      const key = (keyVariable && world.env[keyVariable]) || "";

      const one = (name: string, ready: boolean, needs?: string): Model => {
        // Some runners on this computer pass models with such names on to a service of theirs
        const passedOn = rules.cloudNames.some((end) => name.endsWith(end));
        const here = local && !passedOn;
        return {
          id: given.name || !name ? id : `${id}/${name}`,
          service: id,
          label: name ? `${title} ${name}` : title,
          ready,
          here,
          receiver: here ? messages.thisComputer : (given.receiver ?? (passedOn ? title : (address?.hostname ?? title))),
          needs,
          maxCharacters: given.maxCharacters,
          ask: ways[way]({ ...given, name, url }, key, rules, messages, world),
        };
      };

      if (keyVariable && !key) return [one(given.name ?? "", false, keyVariable)];
      if (way === "claudeCode") return [one(given.name ?? "", await commandWorks(rules, world))];
      if (given.name && keyVariable) return [one(given.name, true)];
      const names = await namesAt(url, key, rules.findSeconds, world.send);
      if (given.name) return [one(given.name, names !== null)];
      return names?.length ? names.map((name) => one(name, true)) : [one("", false)];
    }),
  );
  const rank = (model: Model) => (model.ready ? (model.here ? 1 : 0) : 2);
  return found.flat().sort((a, b) => rank(a) - rank(b));
}
