import type { Settings } from "../config/types.ts";
import type { Files } from "../source/files.ts";
import { fill } from "../text/fill.ts";

export type Pack = { prompt: string; sent: Map<string, string>; leftOut: string[]; characters: number };

const numbered = (text: string) =>
  text
    .split("\n")
    .map((line, i) => `${i + 1}| ${line}`)
    .join("\n");

/** The text that the model gets: the most telling files first, as many as fit. Secrets are never included. */
export async function packFiles(files: Files, rules: Settings["review"], testFiles: string, limit = rules.maxCharacters): Promise<Pack> {
  const skip = new RegExp(rules.skipFiles, "i");
  const tests = new RegExp(testFiles);
  // !tests|x: neither a test nor something that x matches
  const order = rules.order.map((rule) => {
    if (!rule.startsWith("!tests|")) return (name: string) => new RegExp(rule, "i").test(name) && !(rule && tests.test(name));
    const not = new RegExp(rule.slice("!tests|".length), "i");
    return (name: string) => !tests.test(name) && !not.test(name);
  });
  const rank = (name: string) => order.findIndex((test) => test(name));
  const names = [...files.sizes.keys()];
  const wanted = names.filter((name) => !skip.test(name) && !files.isSecret(name)).sort((a, b) => rank(a) - rank(b));

  const sent = new Map<string, string>();
  const leftOut: string[] = [];
  const pieces: string[] = [];
  const list = names.join("\n").slice(0, limit / 10);
  let characters = list.length;
  for (const name of wanted) {
    if ((files.sizes.get(name) ?? 0) > rules.maxFileCharacters * 4) {
      if ((await files.text(name)) !== null) leftOut.push(name);
      continue;
    }
    const text = await files.text(name);
    if (text === null || !text.trim()) continue;
    const piece = `===== FILE ${name}\n${numbered(text)}`;
    if (text.length > rules.maxFileCharacters || characters + piece.length > limit) {
      leftOut.push(name);
      continue;
    }
    characters += piece.length;
    pieces.push(piece);
    sent.set(name, text);
  }
  return { prompt: fill(rules.prompt, { list, files: pieces.join("\n\n") }), sent, leftOut, characters };
}
