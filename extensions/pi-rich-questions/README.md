# pi-rich-questions

Interactive detailed Q&A for Pi without summarizing away context.

## What it adds

- `/answer-rich` — extracts questions from the last assistant message, preserving detailed wording, explanations, recommendations, caveats, option notes, and tradeoffs.
- `ask_rich_questions` — a tool the model can call for structured user input with full context.

Both entry points require Pi's interactive TUI mode. RPC, JSON, and print modes receive an actionable error instead of attempting to open an unsupported custom component.

`/answer-rich` extracts question structure with `gpt-5.4-mini` only. It prefers `openai-codex/gpt-5.4-mini`, then falls back through other available `gpt-5.4-mini` providers. It requests low reasoning when the selected model supports it.

If extraction fails or no authenticated extraction model is available, `/answer-rich` creates one broad multiline fallback question containing the full original assistant message.

## Design rules

- Short labels are only for navigation.
- Full questions, Markdown context, recommendations, caveats, and option details remain visible.
- Width is ANSI/Unicode-safe, and long content is vertically scrollable.
- Questions, custom answers, option notes, and additional text can be multiline.
- Users can attach a separate response note to any predefined radio or checkbox option.
- The review screen always includes an optional multiline “Additional freeform text” box.
- Model-facing results are self-contained: every presented option is echoed in order with its label, stable value, recommendation and selection state, descriptions/details/presenter note, user note, followed by the selected answer.
- Existing `pi-answer` and `pi-mono-ask-user-question` packages should remain disabled to avoid competing Q&A tools.

## Keys

- `Ctrl+H` — toggle guide
- `↑/↓` — move across options
- `Enter` — select, continue, save a note, or submit
- `Space` — toggle checkbox options
- `N` — add/edit a response note on the current predefined option
- `Shift+Enter` — newline in text, custom answers, option notes, and additional text
- `Tab` — next question; `→` also advances when an editor is not active
- `Shift+Tab` — previous question; `←` also goes back when an editor is not active
- `PgUp` / `PgDn` — scroll long form content
- `←` / `→`, `↑` / `↓`, `Home` / `End`, `Ctrl+U` / `Ctrl+D` — retain normal Pi Editor behavior while editing
- `Esc` — exit the active editor first; press again to cancel
- `Ctrl+C` — cancel immediately from any state

## Development

```bash
npm install
npm run check
```

`npm run check` runs strict TypeScript checking followed by the Bun test suite with text and LCOV coverage.

## Files

The package source lives under `extensions/pi-rich-questions/`. Pi loads `index.ts`, which registers the public tool and command while focused modules handle schema, normalization, state, Markdown rendering, layout/viewport behavior, extraction, and formatting.
