import { complete, type UserMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { BorderedLoader } from "@earendil-works/pi-coding-agent";
import { Editor, type EditorTheme, Key, matchesKey, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";

// pi-rich-questions
// Interactive questions that preserve full detail instead of replacing nuanced prompts
// with one-line summaries. Short labels are used only for navigation/review.

type QuestionType = "radio" | "checkbox" | "text";

interface RichOption {
	value?: string;
	label: string;
	description?: string;
	details?: string;
	recommended?: boolean;
}

interface RichQuestion {
	id: string;
	type: QuestionType;
	label?: string;
	prompt: string;
	body?: string;
	context?: string;
	recommendation?: string;
	caveats?: string;
	options?: RichOption[];
	allowOther?: boolean;
	required?: boolean;
	placeholder?: string;
	default?: string | string[];
}

interface NormalizedQuestion extends RichQuestion {
	label: string;
	options: RichOption[];
	allowOther: boolean;
	required: boolean;
}

interface RichAskInput {
	title?: string;
	description?: string;
	questions: RichQuestion[];
}

interface RichAnswer {
	id: string;
	type: QuestionType;
	value: string | string[];
	wasCustom: boolean;
}

interface RichFormResult {
	title?: string;
	questions: NormalizedQuestion[];
	answers: RichAnswer[];
	additionalText?: string;
	cancelled: boolean;
}

const OptionSchema = Type.Object({
	value: Type.Optional(Type.String({ description: "Stable value returned when selected. Defaults to label." })),
	label: Type.String({ description: "Short option label. Do not put all details here." }),
	description: Type.Optional(Type.String({ description: "Full option explanation. Preserve recommendations, caveats, tradeoffs, and details." })),
	details: Type.Optional(Type.String({ description: "Additional multiline details for this option." })),
	recommended: Type.Optional(Type.Boolean({ description: "Whether this option is recommended." })),
});

const QuestionSchema = Type.Object({
	id: Type.String({ description: "Unique identifier for this question" }),
	type: Type.Unsafe<QuestionType>({
		type: "string",
		enum: ["radio", "checkbox", "text"],
		description: "radio = single choice, checkbox = multiple choices, text = freeform answer",
	}),
	label: Type.Optional(Type.String({ description: "Short navigation label only. Must not replace the full prompt." })),
	prompt: Type.String({ description: "The full question, verbatim or detail-preserving. Multi-line text is allowed." }),
	body: Type.Optional(Type.String({ description: "Full explanation before/after the question. Preserve details; do not summarize." })),
	context: Type.Optional(Type.String({ description: "Important context needed to answer. Preserve details; do not summarize." })),
	recommendation: Type.Optional(Type.String({ description: "Recommendation or default choice, if any, with rationale." })),
	caveats: Type.Optional(Type.String({ description: "Caveats, constraints, risks, or tradeoffs relevant to the decision." })),
	options: Type.Optional(Type.Array(OptionSchema, { description: "Options with full descriptions/details." })),
	allowOther: Type.Optional(Type.Boolean({ description: "Show an Other/custom answer field. Default true for radio/checkbox." })),
	required: Type.Optional(Type.Boolean({ description: "Whether an answer is required. Default true." })),
	placeholder: Type.Optional(Type.String({ description: "Placeholder for text/custom answer editor" })),
	default: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())], { description: "Default answer(s)" })),
});

const RichAskParams = Type.Object({
	title: Type.Optional(Type.String({ description: "Form title" })),
	description: Type.Optional(Type.String({ description: "Detailed form-level instructions. Multi-line text is allowed." })),
	questions: Type.Array(QuestionSchema, { description: "Detailed questions to ask. Preserve full context and option details." }),
});

const EXTRACTION_MODEL_PREFERENCES = [
	{ provider: "openai-codex", id: "gpt-5.4-mini" },
	{ provider: "openai", id: "gpt-5.4-mini" },
	{ provider: "github-copilot", id: "gpt-5.4-mini" },
	{ provider: "openrouter", id: "openai/gpt-5.4-mini" },
];
const EXTRACTION_THINKING_LEVEL = "low" as const;

const EXTRACTION_SYSTEM_PROMPT = `You extract answerable questions from an assistant message for an interactive TUI.

Return ONLY a JSON object:
{
  "title": "optional short title",
  "description": "optional full introductory text copied/preserved from the assistant message",
  "questions": [
    {
      "id": "stable_snake_case_id",
      "type": "radio | checkbox | text",
      "label": "short navigation label only",
      "prompt": "FULL question text. Preserve exact wording and line breaks when possible.",
      "body": "FULL surrounding explanation that is needed to answer. Copy/preserve detail; do not summarize.",
      "context": "Any additional relevant context copied/preserved from nearby text.",
      "recommendation": "Recommendation/default and rationale, if present.",
      "caveats": "Constraints, caveats, risks, or tradeoffs, if present.",
      "options": [
        {
          "label": "short label",
          "value": "stable value, optional",
          "description": "FULL option explanation copied/preserved. Do not compress to one sentence.",
          "details": "Additional option details/tradeoffs/caveats copied/preserved.",
          "recommended": false
        }
      ],
      "allowOther": true,
      "required": true
    }
  ]
}

Critical rules:
- Preserve details. This extension exists because summaries are harmful.
- The visible prompt/body/context/option descriptions must be detailed enough that the user never needs the original message.
- Prefer copying verbatim spans from the assistant message over paraphrasing.
- Use label only for navigation; never use it as the main user-facing question.
- Extract all questions requiring user input, in order.
- If a question clearly asks for one choice, use radio. If it asks for multiple choices, use checkbox. Otherwise use text.
- Include concrete options only when the assistant message offers them.
- Preserve recommendations, caveats, explanations, default suggestions, and tradeoffs.
- If no questions are found, return {"questions":[]}.
`;

function normalize(input: RichAskInput): { title?: string; description?: string; questions: NormalizedQuestion[] } {
	const used = new Set<string>();
	const questions = input.questions.map((q, i) => {
		let id = cleanId(q.id || q.label || q.prompt || `question_${i + 1}`);
		let n = 2;
		while (used.has(id)) {
			id = `${id}_${n++}`;
		}
		used.add(id);
		return {
			...q,
			id,
			label: (q.label || `Q${i + 1}`).trim(),
			options: (q.options || []).filter((o) => o && typeof o.label === "string" && o.label.trim().length > 0),
			allowOther: q.type === "text" ? false : q.allowOther !== false,
			required: q.required !== false,
		} as NormalizedQuestion;
	});
	return { title: input.title, description: input.description, questions };
}

function cleanId(text: string): string {
	const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
	return id || "question";
}

function hardWrap(text: string, width: number): string[] {
	const max = Math.max(8, width);
	const out: string[] = [];
	for (const rawLine of String(text ?? "").split("\n")) {
		if (rawLine.length === 0) {
			out.push("");
			continue;
		}
		const words = rawLine.trim().split(/\s+/).filter((p) => p.length > 0);
		let line = "";
		for (const part of words) {
			let word = part;
			while (word.length > max) {
				if (line.trim().length > 0) {
					out.push(line.trimEnd());
					line = "";
				}
				out.push(word.slice(0, max));
				word = word.slice(max);
			}
			if (!line) {
				line = word;
			} else if (line.length + 1 + word.length <= max) {
				line += ` ${word}`;
			} else {
				out.push(line.trimEnd());
				line = word;
			}
		}
		if (line.length > 0) out.push(line.trimEnd());
	}
	return out.length ? out : [""];
}

function wrapBlock(text: string | undefined, width: number, options: { prefix?: string; color?: (s: string) => string } = {}): string[] {
	if (!text || text.trim().length === 0) return [];
	const prefix = options.prefix ?? "";
	const available = Math.max(8, width - prefix.length);
	return hardWrap(text, available).map((line) => prefix + (options.color ? options.color(line) : line));
}

function makeEditorTheme(theme: any): EditorTheme {
	return {
		borderColor: (s) => theme.fg("accent", s),
		selectList: {
			selectedPrefix: (s: string) => theme.fg("accent", s),
			selectedText: (s: string) => theme.fg("accent", s),
			description: (s: string) => theme.fg("muted", s),
			scrollInfo: (s: string) => theme.fg("dim", s),
			noMatch: (s: string) => theme.fg("warning", s),
		} as any,
	};
}

function optionValue(option: RichOption): string {
	return option.value ?? option.label;
}

function answersToText(questions: NormalizedQuestion[], answers: RichAnswer[], additionalText?: string): string {
	const lines: string[] = [];
	for (const answer of answers) {
		const question = questions.find((q) => q.id === answer.id);
		const label = question?.label || answer.id;
		lines.push(`Q: ${question?.prompt || label}`);
		if (answer.type === "checkbox") {
			const values = Array.isArray(answer.value) ? answer.value : [String(answer.value)];
			lines.push(`A: ${values.length ? values.join(", ") : "(none selected)"}`);
		} else {
			lines.push(`A: ${String(answer.value || "(empty)")}`);
		}
		lines.push("");
	}
	const extra = additionalText?.trim();
	if (extra) {
		lines.push("Additional notes:");
		lines.push(extra);
		lines.push("");
	}
	return lines.join("\n").trim();
}

async function runRichForm(ctx: ExtensionContext, input: RichAskInput): Promise<RichFormResult> {
	const normalized = normalize(input);
	const questions = normalized.questions;

	return await ctx.ui.custom<RichFormResult>((tui, theme, _kb, done) => {
		let current = 0;
		let cursor = 0;
		let submitMode = false;
		let editingOtherFor: string | null = null;
		let showHelp = false;
		let additionalText = "";
		let cachedWidth: number | undefined;
		let cachedLines: string[] | undefined;

		const radio = new Map<string, { value: string; label: string; wasCustom: boolean }>();
		const checks = new Map<string, Set<string>>();
		const checkCustom = new Map<string, string>();
		const text = new Map<string, string>();
		const editor = new Editor(tui, makeEditorTheme(theme));

		for (const q of questions) {
			if (q.type === "checkbox") {
				checks.set(q.id, new Set(Array.isArray(q.default) ? q.default : []));
			} else if (q.type === "text" && typeof q.default === "string") {
				text.set(q.id, q.default);
			} else if (q.type === "radio" && typeof q.default === "string") {
				const opt = q.options.find((o) => optionValue(o) === q.default || o.label === q.default);
				if (opt) radio.set(q.id, { value: optionValue(opt), label: opt.label, wasCustom: false });
			}
		}

		function invalidate() {
			cachedWidth = undefined;
			cachedLines = undefined;
			tui.requestRender();
		}

		function q(): NormalizedQuestion {
			return questions[current];
		}

		function optionCount(question: NormalizedQuestion): number {
			return question.type === "text" ? 0 : question.options.length + (question.allowOther ? 1 : 0);
		}

		function answered(question: NormalizedQuestion): boolean {
			if (question.type === "text") return (text.get(question.id) ?? "").trim().length > 0;
			if (question.type === "radio") return radio.has(question.id);
			const set = checks.get(question.id);
			return (set && set.size > 0) || (checkCustom.get(question.id) ?? "").trim().length > 0;
		}

		function allRequiredAnswered(): boolean {
			return questions.every((question) => !question.required || answered(question));
		}

		function saveEditor() {
			if (submitMode) {
				additionalText = editor.getText();
				return;
			}
			const question = q();
			if (editingOtherFor) {
				const target = questions.find((item) => item.id === editingOtherFor);
				const value = editor.getText().trim();
				if (target?.type === "radio") {
					if (value) radio.set(target.id, { value, label: value, wasCustom: true });
					else radio.delete(target.id);
				} else if (target?.type === "checkbox") {
					if (value) checkCustom.set(target.id, value);
					else checkCustom.delete(target.id);
				}
				editingOtherFor = null;
				editor.setText("");
				return;
			}
			if (question.type === "text") {
				const value = editor.getText();
				if (value.trim()) text.set(question.id, value);
				else text.delete(question.id);
			}
		}

		function go(index: number) {
			saveEditor();
			current = Math.max(0, Math.min(questions.length - 1, index));
			cursor = 0;
			submitMode = false;
			editingOtherFor = null;
			if (q().type === "text") editor.setText(text.get(q().id) ?? "");
			else editor.setText("");
			invalidate();
		}

		function enterSubmitMode() {
			saveEditor();
			submitMode = true;
			editingOtherFor = null;
			editor.setText(additionalText);
			invalidate();
		}

		function finish(cancelled: boolean) {
			saveEditor();
			const answers: RichAnswer[] = [];
			for (const question of questions) {
				if (question.type === "text") {
					answers.push({ id: question.id, type: question.type, value: text.get(question.id) ?? "", wasCustom: true });
				} else if (question.type === "radio") {
					const selected = radio.get(question.id);
					answers.push({ id: question.id, type: question.type, value: selected?.value ?? "", wasCustom: selected?.wasCustom ?? false });
				} else {
					const values = [...(checks.get(question.id) ?? new Set<string>())];
					const custom = checkCustom.get(question.id)?.trim();
					if (custom) values.push(custom);
					answers.push({ id: question.id, type: question.type, value: values, wasCustom: Boolean(custom) });
				}
			}
			done({ title: normalized.title, questions, answers, additionalText, cancelled });
		}

		function startOther(question: NormalizedQuestion) {
			editingOtherFor = question.id;
			if (question.type === "radio") {
				const existing = radio.get(question.id);
				editor.setText(existing?.wasCustom ? existing.value : "");
			} else {
				editor.setText(checkCustom.get(question.id) ?? "");
			}
			invalidate();
		}

		function handleInput(data: string) {
			if (matchesKey(data, Key.ctrl("h"))) {
				showHelp = !showHelp;
				invalidate();
				return;
			}

			if (matchesKey(data, Key.escape)) {
				finish(true);
				return;
			}

			if (editingOtherFor) {
				if (matchesKey(data, Key.enter) && !matchesKey(data, Key.shift("enter"))) {
					saveEditor();
					if (current < questions.length - 1) go(current + 1);
					else enterSubmitMode();
					return;
				}
				editor.handleInput(data);
				invalidate();
				return;
			}

			if (submitMode) {
				if (matchesKey(data, Key.enter) && !matchesKey(data, Key.shift("enter")) && allRequiredAnswered()) {
					finish(false);
				} else if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) {
					saveEditor();
					submitMode = false;
					current = questions.length - 1;
					if (q().type === "text") editor.setText(text.get(q().id) ?? "");
					else editor.setText("");
					invalidate();
				} else {
					editor.handleInput(data);
					additionalText = editor.getText();
					invalidate();
				}
				return;
			}
			if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) {
				if (current < questions.length - 1) go(current + 1);
				else enterSubmitMode();
				return;
			}
			if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) {
				if (current > 0) go(current - 1);
				return;
			}

			const question = q();
			if (question.type === "text") {
				if (matchesKey(data, Key.enter) && !matchesKey(data, Key.shift("enter"))) {
					saveEditor();
					if (current < questions.length - 1) go(current + 1);
					else enterSubmitMode();
					return;
				}
				editor.handleInput(data);
				invalidate();
				return;
			}

			const total = optionCount(question);
			if (matchesKey(data, Key.up)) {
				cursor = Math.max(0, cursor - 1);
				invalidate();
				return;
			}
			if (matchesKey(data, Key.down)) {
				cursor = Math.min(total - 1, cursor + 1);
				invalidate();
				return;
			}

			if (question.type === "radio" && matchesKey(data, Key.enter)) {
				const isOther = question.allowOther && cursor === question.options.length;
				if (isOther) return startOther(question);
				const opt = question.options[cursor];
				if (opt) radio.set(question.id, { value: optionValue(opt), label: opt.label, wasCustom: false });
				if (current < questions.length - 1) go(current + 1);
				else enterSubmitMode();
				return;
			}

			if (question.type === "checkbox" && matchesKey(data, Key.space)) {
				const isOther = question.allowOther && cursor === question.options.length;
				if (isOther) return startOther(question);
				const opt = question.options[cursor];
				if (opt) {
					const set = checks.get(question.id) ?? new Set<string>();
					const value = optionValue(opt);
					if (set.has(value)) set.delete(value);
					else set.add(value);
					checks.set(question.id, set);
					invalidate();
				}
				return;
			}

			if (question.type === "checkbox" && matchesKey(data, Key.enter)) {
				if (current < questions.length - 1) go(current + 1);
				else enterSubmitMode();
			}
		}

		function renderHelp(contentWidth: number): string[] {
			const lines: string[] = [];
			lines.push("");
			lines.push(theme.fg("accent", theme.bold("Guide")));
			const guide = [
				"Ctrl+H toggles this guide.",
				"Radio questions: use ↑/↓ to move, Enter to select. Choose Other/custom answer to type your own response.",
				"Checkbox questions: use ↑/↓ to move, Space to toggle choices, Enter to continue. Other/custom answer accepts multi-line text.",
				"Text answers: type freely. Shift+Enter inserts a newline; Enter moves to the next question or review screen.",
				"Navigation: Tab or → moves forward; Shift+Tab or ← moves back.",
				"Cancel: Esc cancels the interactive flow and returns to normal conversation without submitting answers.",
				"No content is intentionally clipped. Long questions, options, and answers wrap onto additional lines.",
			];
			for (const item of guide) {
				for (const line of wrapBlock(item, contentWidth - 2, { prefix: "• ", color: (s) => theme.fg("muted", s) })) lines.push(line);
			}
			return lines;
		}

		function renderQuestion(width: number): string[] {
			const question = q();
			const contentWidth = Math.max(32, Math.min(width - 2, 120));
			const lines: string[] = [];
			const add = (s = "") => lines.push(s);
			const section = (name: string) => add(theme.fg("accent", theme.bold(name)));

			add(theme.fg("accent", "─".repeat(Math.min(contentWidth, 120))));
			if (normalized.title) add(theme.fg("accent", theme.bold(normalized.title)));
			if (normalized.description) {
				for (const line of wrapBlock(normalized.description, contentWidth, { color: (s) => theme.fg("muted", s) })) add(line);
			}
			add(theme.fg("dim", `Question ${current + 1}/${questions.length}: ${question.label}`));
			add("");

			section("Question");
			for (const line of wrapBlock(question.prompt, contentWidth, { color: (s) => theme.bold(s) })) add(line);
			if (question.required) add(theme.fg("warning", "*required"));

			if (question.body) {
				add("");
				section("Details");
				for (const line of wrapBlock(question.body, contentWidth)) add(line);
			}
			if (question.context) {
				add("");
				section("Context");
				for (const line of wrapBlock(question.context, contentWidth)) add(line);
			}
			if (question.recommendation) {
				add("");
				section("Recommendation");
				for (const line of wrapBlock(question.recommendation, contentWidth, { color: (s) => theme.fg("success", s) })) add(line);
			}
			if (question.caveats) {
				add("");
				section("Caveats / tradeoffs");
				for (const line of wrapBlock(question.caveats, contentWidth, { color: (s) => theme.fg("warning", s) })) add(line);
			}

			if (question.type === "text") {
				add("");
				section("Answer");
				if (question.placeholder && !editor.getText()) {
					for (const line of wrapBlock(question.placeholder, contentWidth, { color: (s) => theme.fg("dim", s) })) add(line);
				}
				for (const line of editor.render(Math.max(20, contentWidth - 2))) add(`  ${line}`);
			} else {
				add("");
				section(question.type === "radio" ? "Options" : "Options (choose any that apply)");
				const selectedRadio = radio.get(question.id);
				const selectedChecks = checks.get(question.id) ?? new Set<string>();
				for (let i = 0; i < question.options.length; i++) {
					const opt = question.options[i];
					const isCursor = i === cursor;
					const selected = question.type === "radio"
						? selectedRadio?.value === optionValue(opt) && !selectedRadio.wasCustom
						: selectedChecks.has(optionValue(opt));
					const marker = question.type === "radio" ? (selected ? "◉" : "○") : (selected ? "☑" : "☐");
					const head = `${isCursor ? "❯" : " "} ${marker} ${i + 1}. ${opt.label}${opt.recommended ? " (recommended)" : ""}`;
					const headColor = isCursor ? "accent" : selected ? "text" : "muted";
					for (const line of wrapBlock(head, contentWidth, { color: (s) => theme.fg(headColor, s) })) add(line);
					if (opt.description) for (const line of wrapBlock(opt.description, contentWidth - 4, { prefix: "    ", color: (s) => theme.fg("text", s) })) add(line);
					if (opt.details) for (const line of wrapBlock(opt.details, contentWidth - 4, { prefix: "    ", color: (s) => theme.fg("muted", s) })) add(line);
				}
				if (question.allowOther) {
					const custom = question.type === "radio" ? selectedRadio?.wasCustom ? selectedRadio.value : "" : checkCustom.get(question.id) ?? "";
					const idx = question.options.length;
					const selected = custom.trim().length > 0;
					const marker = question.type === "radio" ? (selected ? "◉" : "○") : (selected ? "☑" : "☐");
					for (const line of wrapBlock(`${cursor === idx ? "❯" : " "} ${marker} ${idx + 1}. Other / custom answer`, contentWidth, { color: (s) => theme.fg(cursor === idx ? "accent" : "muted", s) })) add(line);
					if (custom) for (const line of wrapBlock(custom, contentWidth - 4, { prefix: "    ", color: (s) => theme.fg("text", s) })) add(line);
					if (editingOtherFor === question.id) {
						add("");
						section("Custom answer");
						for (const line of editor.render(Math.max(20, contentWidth - 2))) add(`  ${line}`);
					}
				}
			}

			if (showHelp) {
				for (const line of renderHelp(contentWidth)) add(line);
			}

			add("");
			const nav = question.type === "checkbox" ? "↑↓ move • Space toggle • Enter next" : question.type === "radio" ? "↑↓ move • Enter select" : "Enter next • Shift+Enter newline";
			add(theme.fg("dim", `${nav} • Tab/←→ next • Shift+Tab/← previous • Ctrl+H guide • Esc cancel`));
			add(theme.fg("accent", "─".repeat(Math.min(contentWidth, 120))));
			return lines;
		}

		function renderSubmit(width: number): string[] {
			const contentWidth = Math.max(32, Math.min(width - 2, 120));
			const currentAdditionalText = submitMode ? editor.getText() : additionalText;
			const result = { title: normalized.title, questions, answers: [] as RichAnswer[], additionalText: currentAdditionalText, cancelled: false };
			for (const question of questions) {
				if (question.type === "text") result.answers.push({ id: question.id, type: question.type, value: text.get(question.id) ?? "", wasCustom: true });
				else if (question.type === "radio") result.answers.push({ id: question.id, type: question.type, value: radio.get(question.id)?.value ?? "", wasCustom: radio.get(question.id)?.wasCustom ?? false });
				else {
					const values = [...(checks.get(question.id) ?? new Set<string>())];
					const custom = checkCustom.get(question.id)?.trim();
					if (custom) values.push(custom);
					result.answers.push({ id: question.id, type: question.type, value: values, wasCustom: Boolean(custom) });
				}
			}
			const lines = [theme.fg("accent", "─".repeat(Math.min(contentWidth, 120))), theme.fg("accent", theme.bold("Review & submit")), ""];
			for (const question of questions) {
				const answer = result.answers.find((a) => a.id === question.id)!;
				lines.push(theme.fg("accent", question.label));
				for (const line of wrapBlock(question.prompt, contentWidth, { prefix: "Q: " })) lines.push(line);
				const value = Array.isArray(answer.value) ? (answer.value.length ? answer.value.join(", ") : "(none selected)") : String(answer.value || "(empty)");
				for (const line of wrapBlock(value, contentWidth, { prefix: "A: ", color: (s) => theme.fg(value === "(empty)" ? "warning" : "success", s) })) lines.push(line);
				lines.push("");
			}

			lines.push(theme.fg("accent", theme.bold("Additional freeform text (optional)")));
			for (const line of wrapBlock("Add anything that should be sent after the structured answers: nuance, constraints, corrections, or extra instructions.", contentWidth, { color: (s) => theme.fg("muted", s) })) lines.push(line);
			for (const line of editor.render(Math.max(20, contentWidth - 2))) lines.push(`  ${line}`);
			lines.push("");

			if (showHelp) {
				for (const line of renderHelp(contentWidth)) lines.push(line);
				lines.push("");
			}
			if (!allRequiredAnswered()) {
				const missing = questions.filter((item) => item.required && !answered(item)).map((item) => item.label).join(", ");
				for (const line of wrapBlock(`Required unanswered: ${missing}`, contentWidth, { color: (s) => theme.fg("warning", s) })) lines.push(line);
			} else {
				lines.push(theme.fg("success", "Press Enter to submit."));
			}
			lines.push(theme.fg("dim", "Type extra notes here • Shift+Enter newline • Enter submit • Shift+Tab/← edit answers • Ctrl+H guide • Esc cancel"));
			lines.push(theme.fg("accent", "─".repeat(Math.min(contentWidth, 120))));
			return lines;
		}

		if (questions[0]?.type === "text") editor.setText(text.get(questions[0].id) ?? "");

		return {
			handleInput,
			invalidate: () => {
				cachedWidth = undefined;
				cachedLines = undefined;
			},
			render(width: number) {
				if (cachedLines && cachedWidth === width) return cachedLines;
				const rendered = submitMode ? renderSubmit(width) : renderQuestion(width);
				cachedWidth = width;
				cachedLines = rendered;
				return rendered;
			},
		};
	});
}

function parseExtraction(text: string): RichAskInput | null {
	try {
		let json = text.trim();
		const fenced = json.match(/```(?:json)?\s*([\s\S]*?)```/);
		if (fenced) json = fenced[1].trim();
		const parsed = JSON.parse(json) as Partial<RichAskInput>;
		if (!parsed || !Array.isArray(parsed.questions)) return null;
		return { title: parsed.title, description: parsed.description, questions: parsed.questions } as RichAskInput;
	} catch {
		return null;
	}
}

function createBroadFallbackQuestion(source: string, reason: string): RichAskInput {
	return {
		title: "Answer assistant request",
		description: `Automatic detailed question extraction failed (${reason}). Instead of losing context, this fallback shows the full original assistant message and gives you one multiline answer box.`,
		questions: [
			{
				id: "answer_original_message",
				type: "text",
				label: "Answer",
				prompt: "Please answer the assistant's question(s) or request using the preserved original message below.",
				body: source,
				placeholder: "Type your full answer here. Multiline answers are supported with Shift+Enter.",
				required: false,
			},
		],
	};
}

async function selectExtractionModel(ctx: ExtensionContext) {
	for (const preference of EXTRACTION_MODEL_PREFERENCES) {
		const model = ctx.modelRegistry.find(preference.provider, preference.id);
		if (!model) continue;
		const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
		if (auth.ok) return { model, auth };
	}

	return null;
}

function resolveExtractionThinking(model: { reasoning?: boolean; thinkingLevelMap?: Record<string, string | null | undefined> }) {
	if (!model.reasoning) return undefined;
	const map = model.thinkingLevelMap;
	if (!map) return EXTRACTION_THINKING_LEVEL;
	if (map.low !== undefined && map.low !== null) return "low" as const;
	// openai-codex gpt-5.4-mini maps pi's "minimal" level to the provider's "low" effort.
	if (map.minimal === "low") return "minimal" as const;
	return undefined;
}

function lastAssistantText(ctx: ExtensionContext): string | undefined {
	const branch = ctx.sessionManager.getBranch();
	for (let i = branch.length - 1; i >= 0; i--) {
		const entry = branch[i];
		if (entry.type !== "message") continue;
		const msg = entry.message as any;
		if (msg.role !== "assistant") continue;
		if (msg.stopReason && msg.stopReason !== "stop") {
			ctx.ui.notify(`Last assistant message incomplete (${msg.stopReason})`, "error");
			return undefined;
		}
		const parts = Array.isArray(msg.content)
			? msg.content.filter((c: any) => c?.type === "text" && typeof c.text === "string").map((c: any) => c.text)
			: [];
		if (parts.length) return parts.join("\n");
	}
	return undefined;
}

export default function richQuestions(pi: ExtensionAPI) {
	pi.registerTool({
		name: "ask_rich_questions",
		label: "Ask Rich Questions",
		description: `Ask the user detailed interactive questions without losing context. Supports radio, checkbox, text, custom/Other answers, and multiline prompts/options/answers.

Use this instead of ask_user_question when the question has explanations, recommendations, caveats, tradeoffs, or long option descriptions. Do not summarize detailed questions into short labels; put the complete detail in prompt/body/context/options[].description/options[].details.`,
		promptSnippet: "Ask detailed interactive questions while preserving full context, caveats, recommendations, and option details",
		promptGuidelines: [
			"Use ask_rich_questions for complex decisions where the user needs full context, recommendations, caveats, or tradeoffs, and also when an interactive form would clearly make answering easier.",
			"Avoid ask_rich_questions for tiny low-stakes clarifications where plain text is simpler.",
			"When using ask_rich_questions, never replace the detailed question with a short summary; use label only for navigation and put the full text in prompt/body/context.",
			"For ask_rich_questions options, keep labels short but preserve full option explanations in description/details.",
			"ask_rich_questions supports multiline user answers; use text questions when a nuanced answer is likely.",
		],
		parameters: RichAskParams as any,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (!ctx.hasUI) {
				return { content: [{ type: "text", text: "Error: UI not available" }], details: { cancelled: true } };
			}
			const input = params as RichAskInput;
			if (!input.questions?.length) {
				return { content: [{ type: "text", text: "Error: no questions provided" }], details: { cancelled: true } };
			}
			const result = await runRichForm(ctx, input);
			if (result.cancelled) return { content: [{ type: "text", text: "User cancelled the rich question form" }], details: result };
			return { content: [{ type: "text", text: answersToText(result.questions, result.answers, result.additionalText) }], details: result };
		},
		renderCall(args, theme) {
			const input = args as Partial<RichAskInput>;
			const count = input.questions?.length ?? 0;
			return new Text(`${theme.fg("toolTitle", theme.bold("ask_rich_questions"))} ${theme.fg("muted", `${count} detailed question${count === 1 ? "" : "s"}`)}`, 0, 0);
		},
		renderResult(result, _options, theme) {
			const details = result.details as RichFormResult | undefined;
			if (details?.cancelled) return new Text(theme.fg("warning", "Cancelled"), 0, 0);
			const text = result.content.find((c: any) => c.type === "text") as { type: "text"; text: string } | undefined;
			return new Text(text?.text ?? "", 0, 0);
		},
	});

	pi.registerCommand("answer-rich", {
		description: "Extract questions from the last assistant message without summarizing away detail",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI) {
				ctx.ui.notify("answer-rich requires interactive mode", "error");
				return;
			}
			if (!ctx.model) {
				ctx.ui.notify("No model selected", "error");
				return;
			}
			const source = lastAssistantText(ctx);
			if (!source) {
				ctx.ui.notify("No assistant message with text found", "error");
				return;
			}

			const extractionSelection = await selectExtractionModel(ctx);
			if (!extractionSelection) {
				ctx.ui.notify("No authenticated gpt-5.4-mini extraction model available; using broad fallback question", "warning");
			}
			const extractionModel = extractionSelection?.model;
			const extractionAuth = extractionSelection?.auth;
			const extractionThinking = extractionModel ? resolveExtractionThinking(extractionModel) : undefined;

			const extracted = extractionModel && extractionAuth ? await ctx.ui.custom<RichAskInput | null>((tui, theme, _kb, done) => {
				const thinkingLabel = extractionThinking ? `:${extractionThinking}` : "";
				const loader = new BorderedLoader(tui, theme, `Extracting detailed questions using ${extractionModel.provider}/${extractionModel.id}${thinkingLabel}...`);
				loader.onAbort = () => done(null);
				const run = async () => {
					if (!extractionAuth.apiKey) throw new Error("Missing API key for extraction model");
					const userMessage: UserMessage = {
						role: "user",
						content: [{ type: "text", text: source }],
						timestamp: Date.now(),
					};
					const response = await complete(extractionModel, { systemPrompt: EXTRACTION_SYSTEM_PROMPT, messages: [userMessage] }, { apiKey: extractionAuth.apiKey, headers: extractionAuth.headers, signal: loader.signal, reasoning: extractionThinking });
					if (response.stopReason === "aborted") return null;
					const responseText = response.content.filter((c): c is { type: "text"; text: string } => c.type === "text").map((c) => c.text).join("\n");
					const parsed = parseExtraction(responseText);
					return parsed ?? createBroadFallbackQuestion(source, "model returned unusable JSON");
				};
				run().then(done).catch((error) => {
					ctx.ui.notify(`Extraction failed: ${(error as Error).message}; using broad fallback question`, "warning");
					done(createBroadFallbackQuestion(source, (error as Error).message));
				});
				return loader;
			}) : createBroadFallbackQuestion(source, "no authenticated gpt-5.4-mini model");

			if (extracted === null) {
				ctx.ui.notify("Cancelled", "info");
				return;
			}
			if (!extracted.questions.length) {
				ctx.ui.notify("No questions found in the last assistant message", "info");
				return;
			}

			// Hard fallback: keep the full assistant message available if the extractor omitted detail.
			for (const q of extracted.questions) {
				if (![q.prompt, q.body, q.context, q.recommendation, q.caveats].some((s) => s && s.length > 160)) {
					q.context = `${q.context ? `${q.context}\n\n` : ""}Full original assistant message, preserved as fallback context:\n\n${source}`;
				}
			}

			const result = await runRichForm(ctx, extracted);
			if (result.cancelled) {
				ctx.ui.notify("Cancelled", "info");
				return;
			}
			const text = answersToText(result.questions, result.answers, result.additionalText);
			if (!text.trim()) {
				ctx.ui.notify("No answers provided", "info");
				return;
			}
			pi.sendMessage({ customType: "rich-answers", content: `I answered your detailed questions as follows:\n\n${text}`, display: true }, { triggerTurn: true });
		},
	});
}
