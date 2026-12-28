import { maker } from "./checks/finding.ts";
import { checkLibraries } from "./checks/libraries.ts";
import { checkProject } from "./checks/project.ts";
import type { Config } from "./config/load.ts";
import { type Finding, SEVERITIES } from "./config/types.ts";
import { type Changes, compareScans } from "./history/compare.ts";
import { lastScan, type Scan, saveScan } from "./history/store.ts";
import type { Model } from "./model/model.ts";
import { markdownReport } from "./report/markdown.ts";
import { packFiles } from "./review/pack.ts";
import { review } from "./review/review.ts";
import { readFiles } from "./source/files.ts";
import { openSource } from "./source/open.ts";
import { fill } from "./text/fill.ts";

export type Outcome = { scan: Scan; before: Scan | null; changes: Changes | null; report: string };
export type Options = { model: Model | null; offline: boolean; tell: (line: string) => void; send?: typeof fetch };

export async function scanTarget(target: string, config: Config, { model, offline, tell, send }: Options): Promise<Outcome> {
  const { settings, texts, messages, store } = config;
  const source = await openSource(target, messages, tell);
  try {
    const files = await readFiles(source.folder, settings);
    if (files.sizes.size === 0) throw new Error(fill(messages.empty, { path: source.name }));
    tell(fill(messages.scanning, { files: files.sizes.size, path: source.name }));
    const make = maker(texts);
    const findings: Finding[] = await checkProject(source.folder, files, settings, make);

    let librariesChecked = false;
    if (offline) tell(messages.offline);
    else {
      try {
        findings.push(...(await checkLibraries(files, settings, messages, make, tell, send)));
        librariesChecked = true;
      } catch (error) {
        tell(fill(messages.librariesFailed, { detail: (error as Error).message }));
      }
    }

    let read: Model | null = null;
    let leftOut: string[] = [];
    if (model) {
      const limit = Math.min(settings.review.maxCharacters, model.maxCharacters ?? Number.POSITIVE_INFINITY);
      const pack = await packFiles(files, settings.review, settings.checks.testFiles, limit);
      const values = { files: pack.sent.size, characters: pack.characters, receiver: model.receiver, label: model.label };
      tell(fill(model.here ? messages.reading : messages.sending, values));
      if (pack.leftOut.length > 0) tell(fill(messages.leftOut, { count: pack.leftOut.length }));
      try {
        const reply = await review(pack, model.ask, settings.review);
        findings.push(...reply.findings);
        if (reply.rejected > 0) tell(fill(messages.rejected, { count: reply.rejected }));
        read = model;
        leftOut = pack.leftOut;
      } catch (error) {
        tell(fill(messages.aiFailed, { detail: (error as Error).message.slice(0, 200) }));
      }
    }

    // The project's own faults first, then libraries that run, then those used in development only
    const group = ({ library }: Finding) => (library ? (library.development ? 2 : 1) : 0);
    findings.sort((a, b) => group(a) - group(b) || SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
    const scan: Scan = {
      form: 2,
      name: source.name,
      when: new Date().toISOString(),
      files: files.sizes.size,
      model: read?.label ?? null,
      librariesChecked,
      findings,
      leftOut,
    };
    const before = await lastScan(store, source.place);
    const changes = before ? await compareScans(before, scan, files) : null;
    const report = await saveScan(store, source.place, scan, markdownReport(scan, changes, messages));
    return { scan, before, changes, report };
  } finally {
    await source.close();
  }
}
