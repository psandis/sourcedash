import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { loadConfig } from "../src/config/load.ts";
import type { Model } from "../src/model/model.ts";
import { scanTarget } from "../src/scan.ts";

const made: string[] = [];
after(() => made.forEach((folder) => rmSync(folder, { recursive: true, force: true })));
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "sd-test-"));
  made.push(path);
  return path;
};
const project = (files: Record<string, string>, git = true) => {
  const root = folder();
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  if (git) {
    const run = (...given: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...given]);
    run("init", "-q");
    run("add", "-A", "-f");
    run("commit", "-q", "-m", "first");
  }
  return root;
};
const GOOD = {
  "README.md": "# X\n\n## Install\n\nnpm install\n",
  LICENSE: "MIT",
  "package.json": JSON.stringify({ scripts: { test: "node --test" } }),
  ".github/workflows/ci.yml": "on: push",
  "src/a.js": "export const add = (a, b) => a - b;\n",
  "tests/a.test.js": "// test",
};
const model = (reply: unknown, seen: string[] = []): Model => ({
  id: "m",
  label: "Test model",
  ready: true,
  here: true,
  receiver: "nobody",
  ask: async (_instructions, prompt) => {
    seen.push(prompt);
    return typeof reply === "string" ? reply : `Here it is:\n${JSON.stringify(reply)}`;
  },
});
const claim = (more = {}) => ({ severity: "high", title: "Add subtracts", why: "a - b", fix: "Use +", file: "src/a.js", quote: "1| export const add = (a, b) => a - b;", ...more });
const home = folder();
const scan = (root: string, use: Model | null = null, send?: typeof fetch, at = home) => {
  const told: string[] = [];
  return scanTarget(root, loadConfig(at), { model: use, offline: !send, tell: (line) => told.push(line), send }).then((done) => ({ ...done, told }));
};
const ids = (found: { key: string }[]) => found.map(({ key }) => key.split(":")[0]).sort();

test("a project in order has nothing to fix", async () => {
  assert.deepEqual(ids((await scan(project(GOOD))).scan.findings), []);
});

test("what is missing is told", async () => {
  const root = project({ "package.json": JSON.stringify({ dependencies: { a: "1" } }), "src/a.js": "process.env.MY_KEY; process.env.NODE_ENV;" });
  const { findings } = (await scan(root)).scan;
  assert.deepEqual(ids(findings), ["ciMissing", "envUnexplained", "licenceMissing", "lockMissing", "readmeMissing", "testsMissing"]);
  assert.match(findings.find(({ key }) => key.startsWith("env"))?.why ?? "", /reads MY_KEY,/);
});

test("a broken package.json is broken, not missing", async () => {
  assert.deepEqual(ids((await scan(project({ ...GOOD, "package.json": "{ oops" }))).scan.findings), ["manifestBroken"]);
});

test("the largest files are shown, the largest first", async () => {
  const big = (mb: number) => "x".repeat(mb * 1024 * 1024 + 1);
  const { findings } = (await scan(project({ ...GOOD, "a.txt": big(1), "b.txt": big(3), "c.txt": big(2) }))).scan;
  assert.match(findings[0].why, /^b\.txt.*c\.txt.*a\.txt/);
});

test("no such folder, an empty folder and a strange address are errors", async () => {
  await assert.rejects(scan("/no/such/folder"), /There is no folder/);
  await assert.rejects(scan(folder()), /nothing to scan/);
  for (const address of ["file:///etc", "https://example.com/a/b", "ext::sh -c id", "https://github.com/a/..", "git@evil.com:a/b"]) {
    await assert.rejects(scan(address), /Only addresses like|There is no folder/, address);
  }
});

test("secrets are told by name and never sent, and links are not followed", async () => {
  const outside = folder();
  writeFileSync(join(outside, "private.txt"), "OUTSIDE-TEXT");
  const root = project({ ...GOOD, ".env": "KEY=TOP-SECRET", "deploy/server.pem": "TOP-SECRET", ".env.example": "KEY=\n" });
  symlinkSync(join(outside, "private.txt"), join(root, "link.txt"));
  const seen: string[] = [];
  const { scan: done } = await scan(root, model({ findings: [] }, seen));
  assert.deepEqual(done.findings.filter(({ severity }) => severity === "critical").map(({ file }) => file), [".env", "deploy/server.pem"]);
  assert.doesNotMatch(seen[0], /TOP-SECRET|OUTSIDE-TEXT/);
  assert.match(seen[0], /1\| KEY=/);
});

test("what Git ignores is not a part of the project", async () => {
  const root = project({ ...GOOD, ".gitignore": "private/\n" });
  mkdirSync(join(root, "private"));
  writeFileSync(join(root, "private", "notes.txt"), "IGNORED-TEXT");
  const seen: string[] = [];
  await scan(root, model({ findings: [] }, seen));
  assert.doesNotMatch(seen[0], /IGNORED-TEXT|notes\.txt/);
});

test("only claims whose quote is in the code are kept", async () => {
  const claims = [
    claim(),
    claim({ quote: "return a / b;" }),
    claim({ file: "src/none.js" }),
    claim({ file: "../../etc/passwd" }),
    claim({ severity: "terrible" }),
    claim({ quote: "a" }),
    null,
  ];
  const { scan: done, told } = await scan(project(GOOD), model({ findings: claims }));
  assert.equal(done.findings.length, 1);
  assert.equal(done.findings[0].line, 1);
  assert.match(told.join("\n"), /not in the code: 5/);
});

test("a reply that is not JSON does not lose the other checks", async () => {
  const { scan: done, told } = await scan(project({ "src/a.js": "1;" }), model("I cannot do that"));
  assert.equal(done.model, null);
  assert.ok(done.findings.length > 0);
  assert.match(told.join("\n"), /no usable reply/);
});

test("a report cannot be drawn on by a model", async () => {
  const evil = claim({ title: "![x](https://evil.example/x)\u001b[2J", why: "<img src=x>\n# Heading" });
  const { report, scan: done } = await scan(project(GOOD), model({ findings: [evil] }));
  const text = readFileSync(report, "utf8");
  assert.doesNotMatch(text, /!\[x\]|(?<!\\)<img|\u001b|^# Heading/m);
  assert.doesNotMatch(done.findings[0].title, /\p{Cc}/u);
});

test("the next scan tells what is new, gone and still there", async () => {
  const root = project({ ...GOOD, "src/b.js": "export const all = [];\n" });
  const second = claim({ file: "src/b.js", title: "Always empty", quote: "export const all = [];" });
  assert.equal((await scan(root, model({ findings: [claim(), second] }))).changes, null);

  // A scan without a model between the two changes nothing about the model's findings
  const between = await scan(root);
  assert.deepEqual([between.changes?.gone.length, between.changes?.unconfirmed.length], [0, 0]);

  writeFileSync(join(root, "src/a.js"), "export const add = (a, b) => a + b;\n");
  const third = await scan(root, model({ findings: [] }));
  assert.deepEqual(third.changes?.gone.map(({ file }) => file), ["src/a.js"]);
  assert.deepEqual(third.changes?.unconfirmed.map(({ file }) => file), ["src/b.js"]);
  assert.deepEqual(ids(third.changes?.added ?? []), ["uncommitted"]);
});

test("each scan is kept, also two in the same second", async () => {
  const [root, own] = [project(GOOD), folder()];
  const reports = [await scan(root, null, undefined, own), await scan(root, null, undefined, own)].map(({ report }) => dirname(report));
  assert.notEqual(reports[0], reports[1]);
  assert.equal(readdirSync(dirname(reports[0])).length, 2);
});

// Put together here, so that nobody takes them for real keys
const mixed = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7d";
const KEYS: Record<string, string> = {
  "GitHub token": `ghp_${mixed.slice(0, 36)}`,
  "OpenAI key": `sk-proj-${mixed}`,
  "Anthropic key": `sk-ant-api03-${mixed}`,
  "AWS key": `AKIA${"Q3EGR7KLM2NP5STU"}`,
  "Google key": `AIza${mixed.slice(0, 35)}`,
  "Slack token": `xoxb-${mixed}`,
  "Stripe key": `sk_live_${mixed}`,
  "Password in an address": "postgres://app:Tr0ub4dor9@db.internal/x",
  "Private key": `-----BEGIN RSA PRIVATE KEY-----\n${mixed}\n${mixed}\n-----END RSA PRIVATE KEY-----`,
};
const secretOf = (key: string) => key.match(/Tr0ub4dor9|aB3dE5fG7hJ9kL1m|Q3EGR7KLM2NP/)?.[0] as string;

test("a key in the code is told, but the key itself goes nowhere", async () => {
  const code = Object.values(KEYS).map((key) => `use(\`${key}\`);`);
  const root = project({ ...GOOD, "src/keys.js": `${code.join("\n")}\nconst password = "hunter2hunter2";\nfinish(all);\n` });
  const seen: string[] = [];
  const evil = claim({ file: "src/keys.js", title: "Key in the code", quote: "finish(all);" });
  const { scan: done, report, told } = await scan(root, model({ findings: [evil] }, seen));
  const found = done.findings.filter(({ key }) => key.startsWith("secretInCode"));
  assert.deepEqual(found.map(({ title }) => title.replace(" written in the code", "")).sort(), [...Object.keys(KEYS), "Possible password or key"].sort());

  const everything = [seen[0], told.join(), JSON.stringify(done), readFileSync(report, "utf8"), readFileSync(join(dirname(report), "report.json"), "utf8")].join("\n");
  for (const key of Object.values(KEYS)) assert.ok(!everything.includes(secretOf(key)), secretOf(key));
  assert.doesNotMatch(everything, /hunter2/);
  assert.match(found.find(({ title }) => title.startsWith("GitHub"))?.why ?? "", /Lines: 1\. Shown here only as ghp_\*{8}\./);
  // The private key had four lines: what comes after it is still on its own line
  assert.equal(done.findings.find(({ by }) => by === "model")?.line, 14);
});

test("examples and invented keys in tests are not urgent", async () => {
  const root = project({
    ...GOOD,
    ".env.example": "API_KEY=your-key-here-123\n",
    "src/b.js": 'const token = "your-token-123456"; const key = process.env.CI; const tokenName = "accessTokenStorage";',
    "tests/b.test.js": `const token = "abcdef123456789"; use("${KEYS["GitHub token"]}");`,
  });
  const { findings } = (await scan(root)).scan;
  assert.deepEqual(findings.map(({ key, severity }) => [key, severity]), [["secretInCode:tests/b.test.js:GitHub token", "low"]]);
});
