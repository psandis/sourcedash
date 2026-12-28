import { spawn } from "node:child_process";

// Settings of a project that could start a program are turned off
const SAFE = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "protocol.ext.allow=never"];

/** Runs git and gives what it wrote, or null when it failed */
export const git = (given: string[]): Promise<string | null> =>
  new Promise((done) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
    const child = spawn("git", [...SAFE, ...given], { env, stdio: ["ignore", "pipe", "ignore"] });
    const heard: Buffer[] = [];
    child.stdout.on("data", (part: Buffer) => heard.push(part));
    child.on("error", () => done(null));
    child.on("close", (code) => done(code === 0 ? Buffer.concat(heard).toString("utf8") : null));
  });
