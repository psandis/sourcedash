# SourceDash

[![npm](https://img.shields.io/npm/v/sourcedash?style=flat-square)](https://www.npmjs.com/package/sourcedash)

Shows what to fix first in a project that you take over.

`sourcedash` scans a folder or a GitHub repository and lists what to fix, the most serious first, with the file, the line and the fix. It checks libraries, keys left in the code, tests and documentation by itself. With `--ai`, a language model of your choice reads the code too, and only findings whose quote is found in the code are shown.

```
CRITICAL GitHub token written in the code
         src/client.js:2
         Lines: 2. Shown here only as ghp_********. If it is real, everyone who can read the repository can use it, also from its history.
         Fix: Cancel it in the service and make a new one, then read it from the environment. Taking it out of the code is not enough.

HIGH     npm start fails for this static export configuration
         package.json:9
         next.config.ts sets output: "export", and Next.js does not support next start with that setting.
         Fix: Remove the start script or change it to serve the out/ directory.

Vulnerable libraries: 2
CRITICAL next 16.0.1, update to 16.4.5 or newer
CRITICAL cross-spawn 7.0.6, update to 7.1.1 or newer, used in development only

Since 2026-12-28 11:14: 2 new, 1 gone, 5 still there
```

## Install

Requires Node 22.18 or newer, and Git.

```bash
npm install -g sourcedash
```

## Use

```bash
sourcedash scan .                                  # without AI
sourcedash scan . --ai                             # a model reads the code too
sourcedash scan . --ai openai                      # with the model that you name
sourcedash scan https://github.com/owner/project   # a GitHub repository
sourcedash scan . --offline                        # without asking about libraries
```

## Choose the AI

Do the setup of one row once, then scan.

| AI | Setup | Scan |
|---|---|---|
| **Claude Code** | Install [Claude Code](https://claude.com/claude-code) and sign in | `sourcedash scan . --ai claude-code` |
| **Claude** | [Make a key](https://platform.claude.com/settings/keys), then `sourcedash key claude` | `sourcedash scan . --ai claude` |
| **OpenAI** | [Make a key](https://platform.openai.com/api-keys), then `sourcedash key openai` | `sourcedash scan . --ai openai` |
| **Gemini** | [Make a key](https://aistudio.google.com/apikey), then `sourcedash key gemini` | `sourcedash scan . --ai gemini` |
| **Grok** | [Make a key](https://console.x.ai), then `sourcedash key grok` | `sourcedash scan . --ai grok` |
| **Ollama**, on your own computer | Start [Ollama](https://ollama.com), then `ollama pull <model>` | `sourcedash scan . --ai ollama/<model>` |
| **Any other** | [Add your own](#add-your-own) | `sourcedash scan . --ai <name>` |

| Command | What it does |
|---|---|
| `sourcedash models` | shows which models are ready and what the others need |
| `sourcedash use openai` | makes this the model of plain `--ai` |
| `sourcedash key openai` | asks for a key and saves it |
| `sourcedash add <name> <address> [model]` | adds a service or a server |

**Another model of the same service:** put its name after a slash. This works with `use` too.

```bash
sourcedash scan . --ai claude-code/claude-sonnet-5-6
```

**Keys** are saved in `~/.sourcedash/keys.env`, which only you can read. The variables `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` and `XAI_API_KEY` are used if they are set. To remove a key, delete its line from the file.

**Models on your own computer** are used only when you name them, or choose them with `use`: they can take most of the memory. The room for the code is set in Ollama with `OLLAMA_CONTEXT_LENGTH`, for example 64000.

### Add your own

Any service or server with the same interface as OpenAI can be added with a name, its base URL and a model:

```bash
sourcedash add my-service https://api.example.com/v1 name-of-the-model
sourcedash key my-service          # if it needs a key
sourcedash scan . --ai my-service
```

A server on your own computer, such as LM Studio:

```bash
sourcedash add lmstudio http://localhost:1234/v1
sourcedash scan . --ai lmstudio
```

## What is checked

| | From |
|---|---|
| Vulnerable libraries and the version that corrects them | [OSV.dev](https://osv.dev), by `package-lock.json`, `pnpm-lock.yaml`, `poetry.lock`, `uv.lock`, `Cargo.lock` and `requirements.txt` |
| Direct npm libraries a major version or more behind | npm registry |
| Keys and passwords in the code | their form: Anthropic, OpenAI, xAI, GitHub, GitLab, AWS, Google, Slack, Stripe, npm, Hugging Face, SendGrid, private keys, passwords in addresses and settings |
| Files of secrets in Git, such as `.env` and `*.pem` | their names |
| README, setup instructions, licence, tests, CI, lock file, `package.json` | the files |
| Environment variables that are not documented | the code, the README and `.env.example` |
| Large files, uncommitted changes, a year without changes | the files and Git |
| Things that do not work as claimed, lost data, security faults, bugs | the model, with `--ai` |

Not covered: `yarn.lock` and `bun.lock`, the history of Git, and whether a found key still works.

## Privacy

| | What is sent | To |
|---|---|---|
| `scan` | names and versions of libraries | osv.dev, registry.npmjs.org |
| `scan --offline` | nothing | |
| `--ai`, model on your own computer | nothing more | |
| `--ai`, other models | the list of files and the text of the code | the service, shown before sending |

- Keys and passwords are hidden when a file is read. The model, the report and the screen get only a mask, such as `ghp_********`. They are recognised by their form, so one in an unusual form is not hidden.
- Files of secrets are not read or sent.
- Files that Git ignores are left out, and links are not followed.
- Nothing in the scanned project is run or installed.
- A GitHub repository is fetched with your own Git to a temporary folder, which is removed after the scan.

## Reports

Each scan is saved in `~/.sourcedash/scans` as `report.md` and `report.json`. The next scan of the same project shows what is new, gone and still there. The findings of a model vary from scan to scan: one that is not repeated while its code is unchanged is listed separately, not as gone.

## Settings

The commands save your choices in `~/.sourcedash/settings.json`:

```json
{
  "start": "my-service",
  "maxCharacters": 200000,
  "models": {
    "my-service": { "url": "https://api.example.com/v1", "name": "name-of-the-model", "keyVariable": "MY_SERVICE_API_KEY" }
  }
}
```

| | |
|---|---|
| `start` | the model of plain `--ai` |
| `maxCharacters` | how much code a model gets at most. Files that do not fit are listed in the report |
| `models` | your own services, and changes to the ready ones |

The rules, texts and instructions are in [data](data).

## Development

```bash
git clone https://github.com/psandis/sourcedash.git
cd sourcedash
npm install
npm test
npm run dev -- scan .
npm run build
```

```text
src/
  cli.ts      the commands
  ask.ts      asks for a key without showing it
  scan.ts     one scan from start to end
  config/     settings and keys
  source/     opens a folder or a repository, reads files, hides keys
  checks/     the checks made without AI
  model/      the models and choosing one
  review/     what a model is sent, and the check of its quotes
  history/    saves scans and compares them
  report/     terminal and Markdown
data/         rules, models, texts
```

## Related

- 🦀 [Dietclaw](https://github.com/psandis/dietclaw) — Codebase health monitor
- 🦀 [Dustclaw](https://github.com/psandis/dustclaw) — Find out what is eating your disk space
- 🦀 [Driftclaw](https://github.com/psandis/driftclaw) — Deployment drift detection across environments
- 🦀 [Feedclaw](https://github.com/psandis/feedclaw) — RSS/Atom feed reader and AI digest builder
- 🦀 [Mymailclaw](https://github.com/psandis/mymailclaw) — Email scanner, categorizer, and cleaner
- 🦀 [Psclawmcp](https://github.com/psandis/psclawmcp) — MCP server for the OpenClaw CLI ecosystem
- 🦀 [Speak2text](https://github.com/psandis/speak2text) — Transcribe audio and video files using OpenAI Whisper
- 🦀 [Stackscope](https://github.com/psandis/stackscope) — Architecture discovery CLI
- 🦀 [Text2speak](https://github.com/psandis/text2speak) — Convert text files to audio using OpenAI TTS
- 🦀 [Wiremonitor](https://github.com/psandis/wiremonitor) — Network traffic web dashboard for wirewatch
- 🦀 [Wirewatch](https://github.com/psandis/wirewatch) — Network traffic monitor with AI-assisted anomaly detection
- 🦀 [OpenClaw](https://github.com/openclaw/openclaw) — The open claw ecosystem

## License

See [MIT](LICENSE)
