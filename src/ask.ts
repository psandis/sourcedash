import { createInterface } from "node:readline";
import { Writable } from "node:stream";

/** Asks for something that must not be seen on the screen. Ctrl+C gives an empty answer. */
export async function askSecret(question: string): Promise<string> {
  const nowhere = new Writable({ write: (_part, _encoding, done) => done() });
  // The reader turns off the terminal's own echo, so it must be there before anybody is asked to type
  const reader = createInterface({ input: process.stdin, output: nowhere, terminal: process.stdin.isTTY === true });
  const answer = new Promise<string>((done) => {
    reader.once("line", done);
    reader.once("SIGINT", () => done(""));
    reader.once("close", () => done(""));
  });
  process.stderr.write(question);
  try {
    return await answer;
  } finally {
    reader.close();
    process.stderr.write("\n");
  }
}
