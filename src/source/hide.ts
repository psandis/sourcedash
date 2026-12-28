import type { Settings, Severity } from "../config/types.ts";

/** shown: the start that all keys of the kind have, and the mask. Never a part of the key itself. */
export type Hidden = { kind: string; severity?: Severity; line: number; shown: string };

/** Hides keys and passwords. The lines stay as many as they were. */
export function hider({ kinds, mask, placeholder }: Settings["secrets"]): (text: string) => { text: string; hidden: Hidden[] } {
  const rules = kinds.map(({ name, pattern, severity }) => ({ name, severity, pattern: new RegExp(pattern, "gm") }));
  const notReal = new RegExp(placeholder, "i");
  return (original) => {
    const hidden: Hidden[] = [];
    let text = original;
    for (const { name, severity, pattern } of rules) {
      text = text.replace(pattern, (whole: string, start: string, ...rest: unknown[]) => {
        const secret = whole.slice(start.length);
        if (notReal.test(secret)) return whole;
        const at = rest.find((one) => typeof one === "number") as number;
        const line = text.slice(0, at).split("\n").length;
        hidden.push({ kind: name, severity, line, shown: severity ? mask : `${start}${mask}` });
        return start + mask + "\n".repeat(secret.split("\n").length - 1);
      });
    }
    return { text, hidden };
  };
}
