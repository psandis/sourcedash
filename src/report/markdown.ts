import type { Finding, Messages } from "../config/types.ts";
import type { Changes } from "../history/compare.ts";
import type { Scan } from "../history/store.ts";
import { fill } from "../text/fill.ts";

// Text from a project or a model is shown as it is, never as a link, a picture or HTML
const safe = (text: string) => text.replace(/[\\`*_[\]<>|!#]/g, "\\$&");
const code = (text: string) => {
  const fence = "`".repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map(([one]) => one.length)) + 1);
  return `${fence} ${text} ${fence}`;
};
const place = ({ file, line }: Finding) => (file ? code(line ? `${file}:${line}` : file) : "");
const listed = (findings: Finding[]) => findings.map((one) => `- **${one.severity}** ${safe(one.title)} ${place(one)}`.trimEnd());

export function markdownReport(scan: Scan, changes: Changes | null, messages: Messages): string {
  const lines = [`# ${fill(messages.titleReport, { name: safe(scan.name) })}`, "", fill(messages.scannedAt, { when: scan.when, files: scan.files })];
  const part = (title: string, content: string[]) => content.length > 0 && lines.push("", `## ${title}`, "", ...content);

  part(
    messages.titleFindings,
    scan.findings.length === 0
      ? [scan.model ? messages.nothing : messages.nothingAi]
      : scan.findings.flatMap((one, i) => [
          ...(i > 0 ? [""] : []),
          `### ${i + 1}. ${one.severity}: ${safe(one.title)}`,
          "",
          ...(one.file ? [place(one), ""] : []),
          safe(one.why),
          "",
          ...(one.quote ? [`> ${code(one.quote)}`, ""] : []),
          safe(fill(messages.fix, { fix: one.fix })),
        ]),
  );
  if (changes) {
    part(messages.titleNew, listed(changes.added));
    part(messages.titleGone, listed(changes.gone));
    part(messages.titleUnconfirmed, listed(changes.unconfirmed));
  }
  part(messages.titleLeftOut, scan.leftOut.map((name) => `- ${code(name)}`));
  part(messages.titleHow, [
    `- ${messages.byChecks}: ${scan.findings.filter((one) => one.by === "check").length}`,
    `- ${scan.model ? `${fill(messages.byModel, { label: safe(scan.model) })}: ${scan.findings.filter((one) => one.by === "model").length}` : messages.notRead}`,
    ...(scan.librariesChecked ? [] : [`- ${messages.offline}`]),
  ]);
  return `${lines.join("\n")}\n`;
}
