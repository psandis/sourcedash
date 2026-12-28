import { type Finding, SEVERITIES, type Settings, type Severity } from "../config/types.ts";
import type { Ask } from "../model/model.ts";
import { fill, flat } from "../text/fill.ts";
import { lineOf } from "./evidence.ts";
import type { Pack } from "./pack.ts";

type Claim = Partial<Record<"severity" | "title" | "why" | "fix" | "file" | "quote", unknown>>;
export type Review = { findings: Finding[]; rejected: number };

function claimsIn(reply: string): Claim[] {
  const found = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)) as { findings?: unknown };
  if (!Array.isArray(found.findings)) throw new Error("findings");
  return found.findings.filter((one): one is Claim => typeof one === "object" && one !== null);
}
// One line of plain text: a reply must not be able to draw in the terminal or the report
const plain = (value: unknown): string => (typeof value === "string" ? flat(value.replace(/[\p{Cc}\p{Cf}]/gu, " ")) : "");

/** Asks the model and keeps only the claims whose quote is in the file that they name */
export async function review(pack: Pack, ask: Ask, rules: Settings["review"]): Promise<Review> {
  const claims = claimsIn(await ask(fill(rules.instructions, { maxFindings: rules.maxFindings }), pack.prompt));
  const findings: Finding[] = [];
  for (const claim of claims.slice(0, rules.maxFindings)) {
    const file = plain(claim.file);
    const text = pack.sent.get(file);
    const quote = typeof claim.quote === "string" ? claim.quote : "";
    const line = text === undefined ? null : lineOf(text, quote, rules.shortestQuote);
    const severity = plain(claim.severity) as Severity;
    const title = plain(claim.title);
    if (line === null || !title || !SEVERITIES.includes(severity)) continue;
    const clean = plain(quote.replace(/^\s*\d+\| ?/gm, ""));
    findings.push({ key: `model:${file}:${clean}`, severity, title, why: plain(claim.why), fix: plain(claim.fix), by: "model", file, line, quote: clean });
  }
  return { findings, rejected: claims.length - findings.length };
}
