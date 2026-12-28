# Changelog

## 2.0.0 - 2026-12-28

Rewritten.

### Added

- `--ai`: a language model reads the code. Findings whose quote is not in the code are dropped
- Claude Code, Claude, OpenAI, Gemini, Grok, Ollama, and any service with the same interface as OpenAI
- `sourcedash models`, `use`, `key` and `add` for choosing a model, saving a key and adding a service
- Known vulnerabilities from OSV.dev for npm, Python and Rust lock files, with the version that corrects them
- Direct npm libraries a major version or more behind
- Keys and passwords in the code, shown only as a mask
- Files of secrets in Git, undocumented environment variables, missing licence, tests, CI and lock file, uncommitted changes
- Comparison with the previous scan
- `--offline`
- Settings in `~/.sourcedash/settings.json`
- CI on Linux, macOS and Windows

### Changed

- Findings in order of importance replace the score
- Requires Node 22.18 or newer
- Reports of version 1 are kept, but not compared with

### Removed

- Runtime libraries: chalk, commander, fast-glob, fs-extra and simple-git
- `data/defaults.jsonc` and the choice of report formats
- Checks for Docker files, a build script and `.env.example`

### Fixed

- `--version` showed the wrong version
- A failed scan left the fetched repository behind
- Two scans in the same second overwrote each other
- The list of large files could miss the largest
- A folder that does not exist got a report
- A broken `package.json` was reported as missing
- Repositories with a dot in their name were saved under a wrong name

## 1.1.0 - 2026-05-21

- Scan of a folder or a GitHub repository, score, Markdown and JSON reports, history of scans
