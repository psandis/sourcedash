export type Severity = "critical" | "high" | "medium" | "low";
export const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low"];

export type Settings = {
  store: string;
  files: { skipFolders: string[]; secretNames: string[]; secretExceptions: string[]; largeFileMb: number; largeFilesShown: number };
  /** pattern: what is hidden, except its first group. The first group must not be secret. */
  secrets: { mask: string; maxFileMb: number; placeholder: string; kinds: { name: string; pattern: string; severity?: Severity }[] };
  checks: { envNames: string; envIgnored: string[]; codeFiles: string; testFiles: string; setupHeading: string; quietDays: number };
  libraries: { service: string; registry: string; timeoutSeconds: number; atOnce: number; behindShown: number };
  review: {
    maxCharacters: number;
    maxFileCharacters: number;
    maxFindings: number;
    shortestQuote: number;
    skipFiles: string;
    order: string[];
    instructions: string;
    prompt: string;
  };
};

export type ModelSettings = {
  title?: string;
  way?: string;
  url?: string;
  name?: string;
  keyVariable?: string;
  /** Where a key is made */
  keyPage?: string;
  /** What to do when it is not ready */
  setup?: string;
  receiver?: string;
  maxCharacters?: number;
  request?: Record<string, unknown>;
};
export type ModelRules = {
  start?: string;
  timeoutSeconds: number;
  findSeconds: number;
  cloudNames: string[];
  claudeCode: { command: string; arguments: string[]; check: string[] };
  anthropic: { version: string; maxTokens: number };
  models: Record<string, ModelSettings>;
};

export type FindingText = { severity: Severity; title: string; why: string; fix: string };
export type FindingTexts = Record<string, FindingText>;
export type Messages = Record<string, string>;

/** One thing to fix. key: the same thing in two scans has the same key. */
export type Finding = {
  key: string;
  severity: Severity;
  title: string;
  why: string;
  fix: string;
  by: "check" | "model";
  file?: string;
  line?: number;
  quote?: string;
  /** Set when it is about a vulnerable library */
  library?: { name: string; version: string; count: number; fixed: string | null; development: boolean };
};
