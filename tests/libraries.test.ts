import assert from "node:assert/strict";
import { test } from "node:test";
import { maker } from "../src/checks/finding.ts";
import { checkLibraries, compareVersions } from "../src/checks/libraries.ts";
import { lockedLibraries } from "../src/checks/locks.ts";
import { loadConfig } from "../src/config/load.ts";
import type { Files } from "../src/source/files.ts";

const { settings, texts, messages } = loadConfig("/no/home");
const files = (texts: Record<string, string>): Files => ({
  sizes: new Map(Object.entries(texts).map(([name, text]) => [name, text.length])),
  tracked: true,
  text: async (name) => texts[name] ?? null,
  hidden: async () => [],
  isSecret: () => false,
});
const isTest = new RegExp(settings.checks.testFiles);
const names = async (texts: Record<string, string>) => (await lockedLibraries(files(texts), isTest)).map((one) => `${one.name}@${one.version}${one.development ? " dev" : ""}`);
const LOCK = JSON.stringify({
  packages: { "": { version: "1.0.0" }, "node_modules/a": { version: "1.2.0" }, "node_modules/a/node_modules/@s/b": { version: "2.0.0", dev: true }, "packages/own": { version: "9.0.0" } },
});

test("each lock file is read", async () => {
  assert.deepEqual(await names({ "package-lock.json": LOCK }), ["a@1.2.0", "@s/b@2.0.0 dev"]);
  const pnpm = "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    x: 1\n\npackages:\n\n  '@biomejs/biome@2.6.10':\n    resolution: {}\n\n  zod@4.0.1:\n    resolution: {}\n\nsnapshots:\n\n  other@1.0.0:\n    x: 1\n";
  assert.deepEqual(await names({ "pnpm-lock.yaml": pnpm }), ["@biomejs/biome@2.6.10", "zod@4.0.1"]);
  const uv = '[[package]]\nname = "own"\nversion = "0.1"\nsource = { editable = "." }\n\n[[package]]\nname = "flask"\nversion = "3.0.0"\nsource = { registry = "x" }\n';
  assert.deepEqual(await names({ "uv.lock": uv }), ["flask@3.0.0"]);
  assert.deepEqual(await names({ "requirements.txt": "flask==3.0.0\nrequests>=2\nuvicorn[standard]==0.30.1 ; x\n" }), ["flask@3.0.0", "uvicorn@0.30.1"]);
  assert.deepEqual(await names({ "tests/fixtures/requirements.txt": "flask==1.0\n", "package-lock.json": "{ broken" }), []);
});

test("versions are compared as numbers", () => {
  assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
  assert.equal(compareVersions("2.0.0", "2.0"), 0);
});

const answers = (reply: (address: string) => unknown) =>
  (async (address: string | URL | Request) => {
    const body = reply(String(address));
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
  }) as typeof fetch;
const fault = (id: string, severity: string, fixed: string[]) => ({
  id,
  summary: `${id} summary`,
  database_specific: { severity },
  affected: [{ package: { name: "a" }, ranges: fixed.map((one) => ({ events: [{ introduced: "0" }, { fixed: one }] })) }],
});

test("one finding for a library: the worst fault, and a version that corrects them all", async () => {
  const known = { F1: fault("F1", "LOW", ["1.2.5"]), F2: fault("F2", "CRITICAL", ["1.1.0", "1.3.0", "2.1.0"]) };
  const send = answers((address) => {
    if (address.endsWith("/querybatch")) return { results: [{ vulns: [{ id: "F1" }, { id: "F2" }] }, {}] };
    if (address.endsWith("/a/latest")) return { version: "3.0.0" };
    return known[address.split("/").at(-1) as "F1"];
  });
  const project = files({ "package-lock.json": LOCK, "package.json": '{"dependencies":{"a":"^1"}}' });
  const found = await checkLibraries(project, settings, messages, maker(texts), () => {}, send);
  assert.deepEqual(found.map(({ severity }) => severity), ["critical", "low"]);
  assert.deepEqual(found[0].library, { name: "a", version: "1.2.0", count: 2, fixed: "1.3.0", development: false });
  assert.match(found[1].why, /a 1\.2\.0, newest 3\.0\.0/);
});

test("a service that does not answer is an error, not a clean result", async () => {
  await assert.rejects(checkLibraries(files({ "package-lock.json": LOCK }), settings, messages, maker(texts), () => {}, answers(() => null)), /404/);
});
