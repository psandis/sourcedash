import { flat } from "../text/fill.ts";

/** The line where a quote starts, or null when the text does not hold it. Spaces and line ends may differ. */
export function lineOf(text: string, quote: string, shortest: number): number | null {
  const wanted = flat(quote.replace(/^\s*\d+\| ?/gm, ""));
  if (wanted.length < shortest) return null;
  let whole = "";
  const starts: number[] = [];
  for (const line of text.split("\n")) {
    const own = flat(line);
    if (own && whole) whole += " ";
    starts.push(whole.length);
    whole += own;
  }
  const at = whole.indexOf(wanted);
  return at < 0 ? null : starts.findLastIndex((start) => start <= at) + 1;
}
