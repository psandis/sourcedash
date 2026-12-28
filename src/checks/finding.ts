import type { Finding, FindingTexts, Severity } from "../config/types.ts";
import { fill, type Values } from "../text/fill.ts";

export type Make = (id: string, values?: Values, more?: { subject?: string; severity?: Severity; file?: string }) => Finding;

/** Makes findings from the texts in the settings */
export const maker =
  (texts: FindingTexts): Make =>
  (id, values = {}, { subject = "", severity, file } = {}) => {
    const { severity: usual, title, why, fix } = texts[id];
    return {
      key: `${id}:${subject}`,
      severity: severity ?? usual,
      title: fill(title, values),
      why: fill(why, values),
      fix: fill(fix, values),
      by: "check",
      ...(file && { file }),
    };
  };
