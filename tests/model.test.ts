import assert from "node:assert/strict";
import type { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { addService, saveKey, saveStart } from "../src/config/save.ts";
import { loadConfig } from "../src/config/load.ts";
import { chooseModel } from "../src/model/choose.ts";
import { findModels, type World } from "../src/model/model.ts";
import { lineOf } from "../src/review/evidence.ts";

const missing = (() => {
  const child = new EventEmitter();
  setImmediate(() => child.emit("error", new Error("missing")));
  return child;
}) as unknown as typeof spawn;
type Call = { address: string; headers: Record<string, string>; body: Record<string, unknown> };
const world = (env: World["env"], calls: Call[] = [], names = ["qwen:4b", "big:cloud"]): World => ({
  env,
  run: missing,
  send: (async (address: string, options: RequestInit) => {
    calls.push({ address, headers: options.headers as Record<string, string>, body: JSON.parse(String(options.body ?? "{}")) });
    if (address.endsWith("/models")) return Response.json({ data: names.map((id) => ({ id })) });
    if (address.endsWith("/messages")) return Response.json({ content: [{ type: "thinking" }, { type: "text", text: "claude" }] });
    return Response.json({ choices: [{ message: { content: "other" } }] });
  }) as typeof fetch,
});
const { models, messages } = loadConfig("/no/home");

test("a model passed on to a service is not called local", async () => {
  const found = await findModels(models, messages, world({ OPENAI_API_KEY: "k" }));
  const by = (id: string) => found.find((model) => model.id === id);
  assert.equal(by("ollama/qwen:4b")?.here, true);
  assert.deepEqual([by("ollama/big:cloud")?.here, by("ollama/big:cloud")?.receiver], [false, "Ollama"]);
  assert.deepEqual([by("openai")?.ready, by("grok")?.needs, by("claude-code")?.ready], [true, "XAI_API_KEY", false]);
});

test("a model on this computer is used only when it is named", async () => {
  const pick = (env: World["env"], named?: string, names = ["qwen:4b"], start?: string) => chooseModel({ ...models, start }, messages, world(env, [], names), named);
  assert.equal((await pick({ OPENAI_API_KEY: "k" })).id, "openai");
  await assert.rejects(pick({}), /name the one that you want: ollama\/qwen:4b/);
  assert.equal((await pick({}, "ollama")).id, "ollama/qwen:4b");
  assert.equal((await pick({ OPENAI_API_KEY: "k" }, undefined, ["qwen:4b"], "ollama/qwen:4b")).here, true);
  await assert.rejects(pick({}, "ollama", ["a", "b"]), /Name one: ollama\/a, ollama\/b/);
  await assert.rejects(pick({}, "ollama", []), /not ready: Start Ollama/);
  await assert.rejects(pick({}, "openai"), /sourcedash key openai/);
  await assert.rejects(pick({}, "constructor"), /no model or service/);
});

test("any model of a service can be named", async () => {
  const calls: Call[] = [];
  const model = await chooseModel(models, messages, world({ OPENAI_API_KEY: "k" }, calls), "openai/another-one");
  await model.ask("rules", "code");
  assert.equal(calls.at(-1)?.body.model, "another-one");
  assert.match(model.label, /another-one/);
});

test("each way asks as its service wants, with its own key only", async () => {
  const calls: Call[] = [];
  const found = await findModels(models, messages, world({ OPENAI_API_KEY: "o", ANTHROPIC_API_KEY: "a" }, calls));
  calls.length = 0;
  assert.equal(await found.find(({ id }) => id === "claude")?.ask("rules", "code"), "claude");
  assert.equal(await found.find(({ id }) => id === "openai")?.ask("rules", "code"), "other");
  assert.deepEqual([calls[0].address, calls[0].headers["x-api-key"]], ["https://api.anthropic.com/v1/messages", "a"]);
  assert.deepEqual([calls[1].address, calls[1].headers.authorization], ["https://api.openai.com/v1/chat/completions", "Bearer o"]);
  assert.equal(calls[1].headers["x-api-key"], undefined);
});

test("code is not sent over an open connection", async () => {
  const unsafe = { ...models, models: { mine: { way: "compatible", url: "http://example.com/v1" } } };
  await assert.rejects(findModels(unsafe, messages, world({})), /must be https/);
});

test("own settings are added to the defaults, and mistakes in them are told", () => {
  const home = mkdtempSync(join(tmpdir(), "sd-test-"));
  try {
    mkdirSync(join(home, ".sourcedash"));
    const write = (text: string) => writeFileSync(join(home, ".sourcedash", "settings.json"), text);
    write('{ "start": "mine", "models": { "mine": { "url": "http://localhost:1/v1" }, "claude": { "name": "other" } } }');
    const own = loadConfig(home).models;
    assert.equal(own.start, "mine");
    assert.deepEqual([own.models.claude.name, own.models.claude.way], ["other", "anthropic"]);
    write("{ oops");
    assert.throws(() => loadConfig(home), /not valid JSON/);
    write('{ "modles": {} }');
    assert.throws(() => loadConfig(home), /unknown name modles/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a quote is found whatever its spaces, and its line is counted from the file", () => {
  const text = "one\n\n  two  words\n\tthree more\n";
  assert.equal(lineOf(text, "3|   two words\n4| three more", 5), 3);
  assert.equal(lineOf(text, "three more", 5), 4);
  assert.equal(lineOf(text, "four more words", 5), null);
  assert.equal(lineOf(text, "one", 5), null);
});

test("a key, a service and a choice are saved without losing the others", async () => {
  const home = mkdtempSync(join(tmpdir(), "sd-test-"));
  const load = () => loadConfig(home, { OPENAI_API_KEY: "" });
  try {
    addService(load(), "mistral", "https://api.example.com/v1/", "large");
    const path = saveKey(load(), "openai", "openai-key-1");
    saveKey(load(), "mistral", "mistral-key-1");
    saveStart(load(), "mistral");
    const { models: own, env, messages: told } = load();
    assert.deepEqual([env.OPENAI_API_KEY, env.MISTRAL_API_KEY], ["openai-key-1", "mistral-key-1"]);
    if (process.platform !== "win32") assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.doesNotMatch(readFileSync(join(home, ".sourcedash", "settings.json"), "utf8"), /key-1/);
    const calls: Call[] = [];
    await (await chooseModel(own, told, world(env, calls))).ask("rules", "code");
    assert.deepEqual([calls.at(-1)?.address, calls.at(-1)?.headers.authorization], ["https://api.example.com/v1/chat/completions", "Bearer mistral-key-1"]);
    assert.throws(() => addService(load(), "openai", "https://x.example/v1"), /already there/);
    assert.throws(() => addService(load(), "plain", "http://x.example/v1"), /must be https/);
    assert.throws(() => saveKey(load(), "openai", 'bad"\nX=1'), /not a key/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
