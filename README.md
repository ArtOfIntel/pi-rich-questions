# Pi Rich Questions

> **The best extension to make Pi ask you questions, according to me 😂.**

Pi Rich Questions adds rich, structured question forms to Pi so context, recommendations, caveats, and option tradeoffs survive the conversation.

## Install

```bash
pi install npm:pi-rich-questions
```

If Pi is already running, run `/reload`; otherwise, start Pi interactively. Then try:

```text
/rich-questions
```

> **That's it!** You don't need to learn anything else; `pi-rich-questions` works automatically out of the box, so you can stop reading here and get back to work. (Or keep scrolling if you're just curious!)

## Usage

### Primary workflow: Automatic tool calls

In normal use, you don't need to do anything. The model can automatically call **`ask_rich_questions`** when one or more questions deserve a rich, structured form instead of plain text.

### Manual trigger: `/rich-questions`

If the model asked questions in plain text, running **`/rich-questions`** extracts them from the latest completed assistant message and opens the interactive form on demand. In an empty session, it offers to send `demo pi-rich-questions` to the active agent.

Both open the same interactive form and send a complete decision record back to the model—preserving full question text, presented choices, and user notes.

Rich forms require **Pi's interactive TUI**. RPC, JSON, and print modes cannot open the custom component and receive an actionable error instead. A model provider is only needed for `/rich-questions` extraction; direct `ask_rich_questions` forms do not require a separate extraction call.

## Features

- 🔘 **Question types:** Radio, checkbox, and freeform text questions
- 📋 **Multi-question:** Multiple related questions in one form
- 🎨 **Markdown context:** Rich formatting for prompts, recommendations, caveats, and option details
- ⭐ **Recommendations:** Visual markers for suggested choices
- ✅ **Field validation:** Optional and required question settings
- ⚙️ **Smart defaults:** Pre-filled radio, checkbox, and text initial values
- ✍️ **Custom answers:** Built-in "Other" option for custom user choices
- 💬 **Option notes:** Per-option user comments on predefined choices
- 📄 **Multiline input:** Text area editing and additional freeform notes
- 🔍 **Review screen:** Summary step to inspect answers before submission
- 📜 **Smart scrolling:** Height-aware viewport for long forms and small terminals
- 🚫 **Clean cancellation:** Explicit cancellation handling without partial submission
- 💾 **Complete record:** Echoes every presented option, selection, and note back to the model
- 🖥️ **Terminal formatting:** ANSI and Unicode-safe display width handling
- 🔑 **Stable keys:** Machine-readable option values separate from display labels

## When it helps

Use Pi Rich Questions for decisions with meaningful explanation or several related inputs: deployment choices, review checklists, requirements gathering, migrations, or any prompt where a one-line clarification would discard useful detail. Plain chat is still better for a tiny, low-stakes question.

## Quick configuration

The first time `/rich-questions` extracts an assistant message, choose either:

1. the current session model with low extraction thinking (recommended; Pi clamps the level to model support), or
2. a dedicated authenticated model and one of its supported thinking levels.

Change the choice with `/rich-questions config`; restore session-model/low-thinking behavior with `/rich-questions reset`. If a dedicated model is unavailable or fails, extraction retries once with the current session model and session thinking. If extraction still fails, the complete assistant message is preserved in one broad multiline fallback question.

See [Commands and configuration](docs/commands-and-configuration.md) for storage, authentication, fallback, privacy, cost, and latency details.

## Essential keys

You don't need to remember any of these keys; it is very intuitive, and there is an in-form guide you can access at any time by pressing `Ctrl+H`.

| Key | Action |
| --- | --- |
| `↑` / `↓` | Move between options |
| `Enter` | Select, continue, save an edit, or submit |
| `Space` | Toggle a checkbox option |
| `N` | Add or edit a response note for a predefined option |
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
