#!/usr/bin/env node
import { spawn } from "node:child_process";
import { askSecret } from "./ask.ts";
import { type Config, loadConfig, version } from "./config/load.ts";
import { addService, saveKey, saveStart } from "./config/save.ts";
import { chooseModel, howToStart } from "./model/choose.ts";
import { findModels, type World } from "./model/model.ts";
import { terminalReport } from "./report/terminal.ts";
import { scanTarget } from "./scan.ts";
import { fill } from "./text/fill.ts";

const tell = (line: string) => console.error(line);
const worldOf = ({ env }: Config): World => ({ send: fetch, env, run: spawn });

async function scan(config: Config, given: string[]): Promise<void> {
  const { models, messages } = config;
  const words = given.filter((one) => !one.startsWith("-"));
  const options = given.filter((one) => one.startsWith("-"));
  const unknown = options.find((one) => one !== "--offline" && one !== "--ai" && !one.startsWith("--ai="));
  if (unknown) throw new Error(fill(messages.unknownCommand, { name: unknown }));
  const ai = options.find((one) => one.startsWith("--ai"));
  let named = ai?.startsWith("--ai=") ? ai.slice("--ai=".length) : undefined;
  // Of two words, the one right after --ai is the model, whichever comes first
  if (ai === "--ai" && words.length === 2) {
    const after = given[given.indexOf(ai) + 1];
    if (words.includes(after)) {
      named = after;
      words.splice(given.indexOf(ai) < given.indexOf(words[0]) ? 0 : 1, 1);
    }
  }
  const [target, extra] = words;
  if (target === undefined) throw new Error(messages.needsTarget);
  if (extra !== undefined) throw new Error(fill(messages.unknownCommand, { name: extra }));

  const model = ai ? await chooseModel(models, messages, worldOf(config), named) : null;
  const done = await scanTarget(target, config, { model, offline: options.includes("--offline"), tell });
  console.log(terminalReport(done.scan, done.changes, done.before, messages));
  console.log(fill(messages.report, { path: done.report }));
}

async function showModels(config: Config): Promise<void> {
  const { models, messages } = config;
  const world = worldOf(config);
  const found = await findModels(models, messages, world);
  const chosen = await chooseModel(models, messages, world).catch(() => null);
  const width = Math.max(...found.map(({ id }) => id.length)) + 2;
  const ready = found.filter((model) => model.ready);
  if (ready.length > 0) console.log(messages.listReady);
  for (const { id, here, receiver } of ready) {
    const place = here ? messages.staysHere : fill(messages.goesTo, { receiver });
    console.log(`  ${id.padEnd(width)}${place}${id === chosen?.id ? messages.chosen : ""}`);
  }
  const others = found.filter((model) => !model.ready);
  if (others.length > 0) console.log(`${ready.length > 0 ? "\n" : ""}${messages.listOther}`);
  for (const model of others) {
    console.log(`  ${model.id.padEnd(width)}${howToStart(model.service, models.models[model.service], model, messages)}`);
  }
  console.log(`\n${messages.howToUse}`);
}

async function use(config: Config, [named]: string[]): Promise<void> {
  const { models, messages } = config;
  if (!named) throw new Error(messages.needsName);
  const { label, receiver } = await chooseModel(models, messages, worldOf(config), named);
  saveStart(config, named);
  console.log(fill(messages.used, { label, receiver }));
}

async function key(config: Config, [id, extra]: string[]): Promise<void> {
  const { models, messages } = config;
  if (!id) throw new Error(messages.needsName);
  if (extra !== undefined) throw new Error(fill(messages.keyOnLine, { id }));
  if (!Object.hasOwn(models.models, id)) throw new Error(fill(messages.unknownModel, { id, ids: Object.keys(models.models).join(", ") }));
  const { title = id, keyPage, keyVariable, setup } = models.models[id];
  if (setup && !keyVariable) throw new Error(fill(messages.keyNotNeeded, { id }));
  if (keyPage) tell(fill(messages.keyWhere, { url: keyPage }));
  const path = saveKey(config, id, (await askSecret(fill(messages.keyAsk, { title }))).trim());
  console.log(fill(messages.keySaved, { path, id }));
}

function add(config: Config, [id, address, name]: string[]): void {
  if (!id || !address) throw new Error(config.messages.needsName);
  addService(config, id, address, name);
  console.log(fill(config.messages.added, { id }));
}

const commands: Record<string, (config: Config, given: string[]) => void | Promise<void>> = { scan, models: showModels, use, key, add };

async function main([command, ...given]: string[]): Promise<void> {
  const config = loadConfig();
  if (!command || given.includes("--help") || ["--help", "-h", "help"].includes(command)) return console.log(config.messages.help);
  if (command === "--version" || command === "-v") return console.log(version());
  if (!Object.hasOwn(commands, command)) throw new Error(fill(config.messages.unknownCommand, { name: command }));
  await commands[command](config, given);
}

main(process.argv.slice(2)).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
