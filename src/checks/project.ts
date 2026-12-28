import type { Finding, Settings } from "../config/types.ts";
import type { Files } from "../source/files.ts";
import { git } from "../source/git.ts";
import type { Make } from "./finding.ts";

const DAY = 86_400_000;
const CI = /^(\.github\/workflows\/.+\.ya?ml|\.gitlab-ci\.yml|\.circleci\/config\.yml|azure-pipelines\.yml|Jenkinsfile|bitbucket-pipelines\.yml)$/;
const LOCKS = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;

export type Manifest = {
  license?: string;
  private?: boolean;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** What can be told for certain from the files themselves */
export async function checkProject(root: string, files: Files, rules: Settings, make: Make): Promise<Finding[]> {
  const names = [...files.sizes.keys()];
  const found: Finding[] = [];
  const { checks } = rules;
  const isTest = new RegExp(checks.testFiles);

  const readmeName = names.find((name) => /^readme(\.(md|markdown|rst|txt))?$/i.test(name));
  const readme = readmeName ? ((await files.text(readmeName)) ?? "") : "";
  if (!readmeName) found.push(make("readmeMissing"));
  else if (!new RegExp(checks.setupHeading, "im").test(readme)) found.push(make("setupMissing", {}, { file: readmeName }));

  let manifest: Manifest | null = null;
  const source = await files.text("package.json");
  if (source !== null) {
    try {
      manifest = JSON.parse(source) as Manifest;
    } catch {
      found.push(make("manifestBroken", {}, { file: "package.json" }));
    }
  }

  const code = names.filter((name) => new RegExp(checks.codeFiles).test(name));
  const hasTests = names.some((name) => isTest.test(name));
  if (code.length > 0 && !hasTests) found.push(make("testsMissing"));
  if (hasTests && manifest && !manifest.scripts?.test) found.push(make("testsNotRun", {}, { file: "package.json" }));
  const libraries = { ...manifest?.dependencies, ...manifest?.devDependencies };
  if (Object.keys(libraries).length > 0 && !names.some((name) => LOCKS.test(name))) found.push(make("lockMissing"));
  if (!names.some((name) => /^(licen[sc]e|copying|unlicense)/i.test(name)) && !manifest?.private) found.push(make("licenceMissing"));
  if (code.length > 0 && !names.some((name) => CI.test(name))) found.push(make("ciMissing"));

  // Settings that the code reads from the environment and nobody has explained
  const explained = [readme, ...(await Promise.all(names.filter((name) => /(^|\/)\.env\.\w+$/.test(name)).map((name) => files.text(name))))].join("\n");
  const wanted = new Set<string>();
  for (const name of code.filter((one) => !isTest.test(one))) {
    for (const [, variable] of ((await files.text(name)) ?? "").matchAll(new RegExp(checks.envNames, "g"))) wanted.add(variable);
  }
  const unexplained = [...wanted].filter((name) => !checks.envIgnored.includes(name) && !explained.includes(name)).sort();
  if (unexplained.length > 0) found.push(make("envUnexplained", { count: unexplained.length, names: unexplained.join(", ") }));

  const limit = rules.files.largeFileMb * 1024 * 1024;
  const large = [...files.sizes].filter(([, size]) => size >= limit).sort(([, a], [, b]) => b - a);
  if (large.length > 0) {
    const shown = large.slice(0, rules.files.largeFilesShown).map(([name, size]) => `${name} (${(size / 1024 / 1024).toFixed(1)} MB)`);
    found.push(make("largeFiles", { count: large.length, limit: rules.files.largeFileMb, names: shown.join(", ") }));
  }

  for (const file of names) {
    const byKind = Map.groupBy(await files.hidden(file), ({ kind }) => kind);
    for (const [kind, [first, ...others]] of byKind) {
      // Tests are full of invented keys: a possible one is not told, and a certain one is not urgent
      if (isTest.test(file) && first.severity) continue;
      const lines = [first, ...others].map(({ line }) => line).join(", ");
      const severity = isTest.test(file) ? "low" : first.severity;
      found.push({ ...make("secretInCode", { kind, shown: first.shown, lines }, { subject: `${file}:${kind}`, severity, file }), line: first.line });
    }
  }

  if (files.tracked) {
    const inGit = new Set(((await git(["-C", root, "ls-files", "-z"])) ?? "").split("\0"));
    for (const file of names.filter((name) => inGit.has(name) && files.isSecret(name) && !isTest.test(name))) {
      found.push(make("secretFile", { file }, { subject: file, file }));
    }
    const changed = ((await git(["-C", root, "status", "--porcelain", "--", "."])) ?? "").split("\n").filter(Boolean);
    if (changed.length > 0) found.push(make("uncommitted", { count: changed.length }));
    const last = Number(await git(["-C", root, "log", "-1", "--format=%ct"])) * 1000;
    const days = Math.floor((Date.now() - last) / DAY);
    if (last > 0 && days > checks.quietDays) found.push(make("quiet", { days }));
  }
  return found;
}
