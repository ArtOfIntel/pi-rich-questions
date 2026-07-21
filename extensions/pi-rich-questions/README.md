# pi-rich-questions

Interactive detailed Q&A for pi without summarizing away context.

## What it adds

- `/answer-rich` — extracts questions from the last assistant message, preserving the detailed wording, explanations, recommendations, caveats, and option tradeoffs in the interactive UI.
- `ask_rich_questions` — a tool the model can call when it needs structured user input with full context.

`/answer-rich` extracts question structure with `gpt-5.4-mini` only. It prefers `openai-codex/gpt-5.4-mini`, then falls back through other available `gpt-5.4-mini` providers. It requests low reasoning when the selected provider/model exposes a low-effort mapping; for `openai-codex/gpt-5.4-mini`, pi's `minimal` level maps to provider low effort.

If extraction fails or no authenticated `gpt-5.4-mini` provider is available, `/answer-rich` creates one broad multiline fallback question containing the full original assistant message instead of failing silently or using a different chat model.

## Design rules

- Short labels are only for navigation.
- The full question, context, recommendations, caveats, and option details remain visible.
- Long text wraps instead of being intentionally clipped.
- Questions and answers can be multi-line.
- The review/submit screen always includes an optional multiline “Additional freeform text” box, appended after the structured answers.
- Existing `pi-answer` and `pi-mono-ask-user-question` packages should remain disabled to avoid competing Q&A tools.

## Keys

- `Ctrl+H` — toggle guide
- `↑/↓` — move across options
- `Enter` — select/continue/submit
- `Space` — toggle checkbox options
- `Shift+Enter` — newline in text/custom answers and in the review-screen additional notes box
- `Tab` / `→` — next question
- `Shift+Tab` / `←` — previous question
- `Esc` — cancel the interactive flow

## Files

Installed as a local extension at:

`~/.pi/agent/extensions/pi-rich-questions/index.ts`
