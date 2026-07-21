# pi-rich-questions

`pi-rich-questions` is a Pi extension for detailed, structured user questions that should not be reduced to short prompts. It provides a rich interactive form, preserves context and option tradeoffs, and returns a self-contained decision record to the model.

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
- Complete model-facing results containing every presented option and the final selection

## Pi interfaces

### `ask_rich_questions`

The model can call `ask_rich_questions` to open a structured form. Use it when a decision includes meaningful context, recommendations, constraints, caveats, or option-level tradeoffs.

The public input shape is:

```ts
{
  title?: string;
  description?: string;
  questions: Array<{
    id: string;
    type: "radio" | "checkbox" | "text";
    label?: string;
    prompt: string;
    body?: string;
    context?: string;
    recommendation?: string;
    caveats?: string;
    options?: Array<{
      value?: string;
      label: string;
      description?: string;
      details?: string;
      note?: string;
      recommended?: boolean;
    }>;
    allowOther?: boolean;
    required?: boolean;
    placeholder?: string;
    default?: string | string[];
  }>;
}
```

Short `label` fields are for navigation only. Full wording belongs in `prompt`, `body`, `context`, `recommendation`, `caveats`, and the option detail fields.

### `/answer-rich`

`/answer-rich` examines the latest completed assistant message, extracts its questions, and opens the same rich form.

Extraction uses `gpt-5.4-mini` only, in this provider order:

1. `openai-codex/gpt-5.4-mini`
2. `openai/gpt-5.4-mini`
3. `github-copilot/gpt-5.4-mini`
4. `openrouter/openai/gpt-5.4-mini`

If no authenticated extraction model is available—or extraction returns unusable data—the command presents one multiline fallback question containing the complete original assistant message. It does not silently switch to another model family.

## Result contract

Completed forms return both structured details and model-facing text.

For every choice question, the model-facing result includes:

- every presented option in its original order
- display label and stable value
- selected state
- recommended state
- description and details
- presenter note
- user response note
- the final selected answer or custom value

Text answers and the review screen’s additional freeform text are also included. This makes the result self-contained even if the original tool-call arguments are unavailable later.

## Interaction keys

- `Ctrl+H` — toggle the guide
- `↑` / `↓` — move between options
- `Enter` — select, continue, save an edited value, or submit
- `Space` — toggle checkbox options
- `N` — add or edit a response note on the current predefined option
- `Shift+Enter` — insert a newline in an active editor
- `Tab` — move to the next question
- `Shift+Tab` — move to the previous question
- `←` / `→` — navigate questions when an editor is not active; otherwise retain editor cursor behavior
- `PgUp` / `PgDn` — scroll long form content
- `Home` / `End`, `Ctrl+U` / `Ctrl+D` — retain normal Pi Editor behavior while editing
- `Esc` — leave the active editor first; press again outside an editor to cancel
- `Ctrl+C` — cancel immediately

## Runtime requirements

Rich forms require Pi’s interactive TUI mode. RPC, JSON, and print modes receive an actionable error instead of attempting to open an unsupported custom component.

The extension uses Pi-provided peer dependencies:

- `@earendil-works/pi-ai`
- `@earendil-works/pi-coding-agent`
- `@earendil-works/pi-tui`
- `typebox`

## Installation

Install the local package through Pi:

```bash
pi install /absolute/path/to/jack-pi-rich-questions
```

For a temporary development run:

```bash
pi -e ./extensions/pi-rich-questions/index.ts
```

The current machine also maintains an auto-discovered deployed copy at:

```text
~/.pi/agent/extensions/pi-rich-questions/
```

After updating an auto-discovered extension, run `/reload` in the active Pi session.

Avoid enabling competing question extensions such as `pi-answer` or `pi-mono-ask-user-question` at the same time unless their overlapping tool behavior is intentional.

## Development

Install development dependencies and run all checks:

```bash
npm install
npm run check
```

Available scripts:

```bash
npm run typecheck
npm test
npm run test:coverage
npm run check
```

`npm run check` performs strict TypeScript checking followed by the Bun test suite with text and LCOV coverage.

## Project structure

```text
jack-pi-rich-questions/
├── README.md
├── docs/
│   └── TODOs.md
├── extensions/
│   └── pi-rich-questions/
│       ├── index.ts          # Tool and command registration
│       ├── schema.ts         # TypeBox tool schema
│       ├── types.ts          # Public and internal data types
│       ├── normalize.ts      # IDs, defaults, and option normalization
│       ├── form-state.ts     # Selection and answer state
│       ├── form.ts           # Pi Editor and TUI interaction wiring
│       ├── form-view.ts      # Question and review rendering
│       ├── markdown.ts       # Markdown theme and rendering adapter
│       ├── layout.ts         # Width-safe wrapping and viewport logic
│       ├── format.ts         # Self-contained model-facing result
│       ├── extraction.ts     # `/answer-rich` extraction and fallback
│       └── README.md         # Installed-extension quick reference
├── test/
├── package.json
└── tsconfig.json
```

## Version history

- `v0.1.0` — original single-file local extension
- `v0.2.0` — modular implementation with tests, Markdown, per-option notes, complete option reporting, terminal-safe layout, scrolling, and hardened interaction behavior

## Documentation roadmap

High-level documentation work is tracked in [`docs/TODOs.md`](docs/TODOs.md).
