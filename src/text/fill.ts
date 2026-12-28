export type Values = Record<string, string | number>;

/** Puts values in the places of a text: {name} */
export const fill = (text: string, values: Values): string =>
  text.replace(/\{(\w+)\}/g, (place, name: string) => String(values[name] ?? place));

/** The same text whatever the spaces and line ends */
export const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
