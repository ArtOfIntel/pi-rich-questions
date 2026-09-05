# Pi Rich Questions quick reference

Pi Rich Questions adds detailed interactive Q&A to Pi without summarizing away context.

## Interfaces

- **`ask_rich_questions`** — a model-callable tool for structured radio, checkbox, and text questions with full prompts, Markdown context, recommendations, caveats, option tradeoffs, defaults, custom answers, and notes.
- **`/rich-questions`** — extracts questions from the latest completed assistant message and opens the same form. In an empty session it can send `demo pi-rich-questions` as a normal user request.

Both require Pi's interactive TUI. RPC, JSON, and print modes cannot display the custom form.

Version `0.4.0` is validated against Pi `0.84.4` and `0.85.x`. Pi-provided runtime modules remain wildcard peers, as recommended by Pi's package guidance, so future Pi releases are not rejected preemptively. `ask_rich_questions` requests preferred JSON Schema constrained sampling and always executes sequentially with other tools.

On first extraction, choose the current session model with clamped low thinking (recommended) or a dedicated authenticated model and supported thinking level. Use `/rich-questions config` to change the preference and `/rich-questions reset` to restore session-model/low-thinking behavior. Extraction runs through Pi's provider-aware model runtime, prefers validated constrained-tool arguments, retains text JSON as a fallback, retries dedicated-model failures with the session model and session thinking, and creates one broad multiline question containing the complete original assistant message after final failure.

## Design rules

- Keep `label` short; put full wording in `prompt`, `body`, `context`, `recommendation`, `caveats`, and option detail fields.
- Give options stable `value` fields when labels may change.
- Presenter `note` fields and user-authored option response notes are separate.
- Results echo every option in order with values, selection/recommendation state, details, notes, and the final answer.
- Long content is ANSI/Unicode-width-aware and scrolls inside a terminal-width modal.
- In fullscreen Pi, the mouse wheel scrolls, options and model rows are clickable, and supported Pi inputs/editors receive pointer events.

## Keys

These are Pi's defaults. Semantic selection, paging, cancellation, submission, and newline help text reflects configured Pi keybindings.

- `Ctrl+H` — toggle guide
- `↑` / `↓` — move between options
- `Enter` — select, continue, save, or submit
- `Space` — toggle a checkbox option
- `N` — add/edit a response note on the current predefined option
- `Shift+Enter` — newline in the active Pi Editor
- `Tab` / `Shift+Tab` — next / previous question
- `←` / `→` — navigate questions outside editors; move the cursor inside editors
- `PgUp` / `PgDn` — scroll the form
- `Esc` — leave the editor first; press again outside an editor to cancel
- `Ctrl+C` — cancel immediately
- Mouse (fullscreen) — wheel to scroll, click choices/model rows, and place supported editor cursors

## More documentation

See the package [README](../../README.md) and [documentation index](../../docs/README.md), especially [authoring questions](../../docs/authoring-questions.md), [commands and configuration](../../docs/commands-and-configuration.md), [interaction and accessibility](../../docs/interaction-and-accessibility.md), and [troubleshooting](../../docs/troubleshooting.md).

For development:

```bash
npm install
npm run check
```
