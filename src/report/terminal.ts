import { styleText } from "node:util";
import type { Finding, Messages, Severity } from "../config/types.ts";
import type { Changes } from "../history/compare.ts";
import type { Scan } from "../history/store.ts";
import { fill } from "../text/fill.ts";

const SHOWN = 12;
const LIBRARIES = 8;
const COLOURS: Record<Severity, "red" | "yellow" | "cyan" | "gray"> = { critical: "red", high: "red", medium: "yellow", low: "gray" };
// File names may hold signs that would move the cursor
const plain = (text: string) => text.replace(/\p{Cc}/gu, "?");

export function terminalReport(scan: Scan, changes: Changes | null, before: Scan | null, messages: Messages): string {
  const lines: string[] = [""];
  const one = ({ severity, title, why, fix, file, line }: Finding) => {
    lines.push(`${styleText(COLOURS[severity], severity.toUpperCase().padEnd(8))} ${styleText("bold", plain(title))}`);
    const indent = " ".repeat(9);
    if (file) lines.push(indent + styleText("cyan", plain(line ? `${file}:${line}` : file)));
    if (why) lines.push(indent + plain(why));
    lines.push(indent + styleText("green", plain(fill(messages.fix, { fix }))), "");
  };
  const own = scan.findings.filter(({ library }) => !library);
  const libraries = scan.findings.flatMap(({ library, severity }) => (library ? [{ ...library, severity }] : []));
  own.slice(0, SHOWN).forEach(one);
  if (scan.findings.length === 0) lines.push(scan.model ? messages.nothing : messages.nothingAi, "");
  if (own.length > SHOWN) lines.push(fill(messages.more, { count: own.length - SHOWN }), "");
  if (libraries.length > 0) {
    lines.push(styleText("bold", fill(messages.libraries, { count: libraries.length })));
    for (const { severity, name, version, fixed, development } of libraries.slice(0, LIBRARIES)) {
      const text = fill(fixed ? messages.libraryFixed : messages.libraryNotFixed, { name, version, fixed: fixed ?? "" });
      lines.push(`${styleText(COLOURS[severity], severity.toUpperCase().padEnd(8))} ${plain(text)}${development ? messages.development : ""}`);
    }
    if (libraries.length > LIBRARIES) lines.push(fill(messages.more, { count: libraries.length - LIBRARIES }));
    lines.push("");
  }
  if (scan.findings.length > 0 && !scan.model) lines.push(messages.tryAi);
  if (changes && before) {
    const count = { when: before.when.slice(0, 16).replace("T", " "), added: changes.added.length, gone: changes.gone.length, still: changes.still.length };
    lines.push(fill(messages.changes, count));
    if (changes.unconfirmed.length > 0) lines.push(fill(messages.unconfirmed, { count: changes.unconfirmed.length }));
  } else lines.push(messages.first);
  return lines.join("\n");
}
