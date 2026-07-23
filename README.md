# Pi Rich Questions

> **The best way Pi ask questions extension, according to the author.**

Pi Rich Questions adds rich, structured question forms to Pi so context, recommendations, caveats, and option tradeoffs survive the conversation.

```bash
pi install npm:pi-rich-questions
```

Then start Pi interactively and ask:

```text
demo pi-rich-questions
```

## Two ways to use it

- **`ask_rich_questions`** is a tool the model can call when one or more questions deserve a form instead of a compressed chat prompt.
- **`/rich-questions`** turns questions in the latest completed assistant message into the same form. In an empty session, it can hand the demo request above to the active agent.

Both preserve full question text and support radio choices, checkbox choices, freeform text, Markdown context, stable option values, defaults, custom answers, per-option response notes, multiline input, and review before submission. Results echo every presented option—not just the selected value—so the next model turn receives a self-contained decision record.

## Features

- Radio, checkbox, and freeform text questions
- Multiple related questions in one form
- Markdown prompts, context, recommendations, caveats, and option details
- Stable machine-readable option values separate from display labels
- Recommended-option markers
- Optional and required questions
- Default radio, checkbox, and text answers
- Custom “Other” answers
- User-authored notes on predefined options
- Multiline answers and additional freeform notes
- Review screen before submission
- ANSI/Unicode-safe width handling
- Height-aware scrolling for long forms and small terminals
- Explicit cancellation behavior
- Complete results containing every presented option and the final selection

## When it helps

Use Pi Rich Questions for decisions with meaningful explanation or several related inputs: deployment choices, review checklists, requirements gathering, migrations, or any prompt where a one-line clarification would discard useful detail. Plain chat is still better for a tiny, low-stakes question.

Rich forms require **Pi's interactive TUI**. RPC, JSON, and print modes cannot open the custom component and receive an actionable error. A model provider is only needed for `/rich-questions` extraction; direct `ask_rich_questions` forms do not require a separate extraction call.

## Quick configuration

The first time `/rich-questions` extracts an assistant message, choose either:

1. the current session model with low extraction thinking (recommended; Pi clamps the level to model support), or
2. a dedicated authenticated model and one of its supported thinking levels.

Change the choice with `/rich-questions config`; restore session-model/low-thinking behavior with `/rich-questions reset`. If a dedicated model is unavailable or fails, extraction retries once with the current session model and session thinking. If extraction still fails, the complete assistant message is preserved in one broad multiline fallback question.

See [Commands and configuration](docs/commands-and-configuration.md) for storage, authentication, fallback, privacy, cost, and latency details.

## Essential keys

| Key | Action |
| --- | --- |
| `↑` / `↓` | Move between options |
| `Enter` | Select, continue, save an edit, or submit |
| `Space` | Toggle a checkbox option |
| `N` | Add or edit a response note for an option |
| `Shift+Enter` | Insert a newline in an editor |
| `Tab` / `Shift+Tab` | Next / previous question |
| `PgUp` / `PgDn` | Scroll the form |
| `Ctrl+H` | Toggle the in-form guide |
| `Esc` | Leave an editor; press again outside an editor to cancel |
| `Ctrl+C` | Cancel immediately |

The [interaction and accessibility guide](docs/interaction-and-accessibility.md) has the complete reference and terminal notes.

## Documentation

- [Documentation index](docs/README.md)
- [Getting started](docs/getting-started.md)
- [Authoring questions](docs/authoring-questions.md)
- [Commands and configuration](docs/commands-and-configuration.md)
- [Result contract](docs/result-contract.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Security and privacy](docs/security-and-privacy.md)
- [Architecture](docs/architecture.md)
- [Development](docs/development.md)
- [Releasing](docs/releasing.md)
- [Changelog](CHANGELOG.md)

## Support and contributing

Search or open a [GitHub issue](https://github.com/ArtOfIntel/pi-rich-questions/issues) for reproducible bugs and feature proposals. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before sending a pull request and [SECURITY.md](SECURITY.md) before reporting a vulnerability.

This project is MIT licensed. No exact minimum Pi version is claimed yet; the current checks use the Pi `0.80.10` development dependency line. See [Getting started](docs/getting-started.md#requirements-and-compatibility) for compatibility guidance.
