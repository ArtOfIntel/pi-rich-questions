# Project Guide

`pi-rich-questions` is a Pi package that provides the `ask_rich_questions` tool and `/rich-questions` command for detailed, structured user input in Pi's interactive TUI.

## Where things are

- `extensions/index.ts` — package entrypoint that keeps Pi's extension list label concise by re-exporting the implementation.
- `extensions/pi-rich-questions/` — extension implementation; `index.ts` registers the public interfaces, `config-ui.ts` and `extraction-config.ts` manage extraction preferences, `tui-compat.ts` bridges optional newer-host mouse APIs, and focused modules handle extraction, normalization, state, rendering, layout, and result formatting.
- `test/` — Bun unit and integration tests.
- `docs/README.md` — task-oriented documentation index; the linked pages cover use, maintenance, and release workflows.
- `docs/TODOs.md` — project documentation task tracker.
- `README.md` — focused public overview, installation, first use, limitations, and deeper-documentation links.
- `CHANGELOG.md` — release history; keep upcoming user-visible work under `[Unreleased]`.
- `CONTRIBUTING.md`, `SECURITY.md`, and `LICENSE` — public project policies.
- `package.json` — npm metadata, Pi manifest, package allowlist, and development scripts.

Run `npm run check` before considering a change complete. It performs strict TypeScript checking and the Bun test suite with coverage. Pi-provided runtime modules use wildcard peers according to Pi's package guidance; exact development locks and the compatibility matrix record verified versions. The minimum development lock is Pi `0.84.4`; compatibility work must also exercise the current `0.85.x` line and the bundled Pi CLI. For release-facing changes, also validate internal Markdown links, inspect `npm pack --dry-run --json`, and run `git diff --check`.

## Keep documentation current

Whenever behavior, interfaces, packaging, or workflows change, review and update `AGENTS.md`, `README.md`, `CHANGELOG.md`, the extension quick-reference README, and every maintained Markdown file under `docs/`. Avoid machine-specific paths or deployment details in public documentation. Add newly important guidance here so future agents and humans inherit it.
