import { keyText, type Theme } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER } from "@earendil-works/pi-tui";
import { optionValue } from "./normalize.js";
import { optionNote, type RichFormState } from "./form-state.js";
import { renderMarkdown } from "./markdown.js";
import { widthSafe, wrapText } from "./layout.js";
import type { NormalizedQuestion, NormalizedRichAskInput } from "./types.js";

export type EditingKind = "text" | "other" | "note" | "additional" | null;

export interface RenderedScreen {
	lines: string[];
	activeStart: number;
	activeEnd: number;
	optionRegions: Array<{ index: number; start: number; end: number }>;
	editorRegion?: { start: number; end: number; indent: number };
}

export interface QuestionViewInput {
	normalized: NormalizedRichAskInput;
	state: RichFormState;
	current: number;
	cursor: number;
	editingKind: EditingKind;
	showHelp: boolean;
	editorLines: string[];
	width: number;
	theme: Theme;
}

function appendIndented(lines: string[], block: string[], width: number, indent = ""): void {
	for (const line of block) lines.push(widthSafe(`${indent}${line}`, width));
}

function editorCursorLine(editorLines: string[]): number {
	const markerLine = editorLines.findIndex((line) => line.includes(CURSOR_MARKER));
	return markerLine >= 0 ? markerLine : Math.max(0, editorLines.length - 1);
}

function appendMarkdownSection(
	lines: string[],
	name: string,
	text: string | undefined,
	width: number,
	theme: Theme,
	color: (value: string) => string = (value) => theme.fg("text", value),
): void {
	if (!text?.trim()) return;
	lines.push("");
	lines.push(widthSafe(theme.fg("accent", theme.bold(name)), width));
	appendIndented(lines, renderMarkdown(text, width, theme, color), width);
}

function isOptionSelected(state: RichFormState, question: NormalizedQuestion, optionIndex: number): boolean {
	if (question.type === "radio") return state.radio.get(question.id)?.optionIndex === optionIndex;
	return state.checks.get(question.id)?.has(optionIndex) ?? false;
}

function renderHelp(width: number, theme: Theme): string[] {
	const lines = ["", theme.fg("accent", theme.bold("Guide"))];
	const moveKeys = `${keyText("tui.select.up")}/${keyText("tui.select.down")}`;
	const confirmKey = keyText("tui.select.confirm");
	const cancelKey = keyText("tui.select.cancel");
	const pageKeys = `${keyText("tui.select.pageUp")}/${keyText("tui.select.pageDown")}`;
	const submitKey = keyText("tui.input.submit");
	const newlineKey = keyText("tui.input.newLine");
	const guide = [
		"Ctrl+H toggles this guide.",
		`Radio: ${moveKeys} move, ${confirmKey} select. Checkbox: ${moveKeys} move, Space toggle, ${confirmKey} continue.`,
		"Press N on a predefined option to add or edit a response note.",
		`Other/custom and text answers support multiple lines with ${newlineKey}.`,
		"Tab moves forward and Shift+Tab moves back; ←/→ navigate only when an editor is not active.",
		`${pageKeys} scroll long content when an editor is not active; editor navigation keys keep editing the answer.`,
		`${cancelKey} exits the active editor first, then cancels. Ctrl+C always cancels. ${submitKey} submits from review.`,
		"In fullscreen mode, use the mouse wheel to scroll, click options to select them, and click editors to position the cursor.",
	];
	for (const item of guide) lines.push(...wrapText(item, width, { prefix: "• ", formatLine: (line) => theme.fg("muted", line) }));
	return lines.map((line) => widthSafe(line, width));
}

export function renderQuestionScreen(input: QuestionViewInput): RenderedScreen {
	const { normalized, state, current, cursor, editingKind, showHelp, editorLines, theme } = input;
	const width = Math.max(1, input.width);
	const question = normalized.questions[current];
	const lines: string[] = [];
	const optionRegions: RenderedScreen["optionRegions"] = [];
	let editorRegion: RenderedScreen["editorRegion"];
	let activeStart = 0;
	let activeEnd = 0;
	const add = (line = "") => lines.push(widthSafe(line, width));

	add(theme.fg("accent", "─".repeat(width)));
	if (normalized.title) add(theme.fg("accent", theme.bold(normalized.title)));
	if (normalized.description) appendIndented(lines, renderMarkdown(normalized.description, width, theme, (value) => theme.fg("muted", value)), width);
	add(theme.fg("dim", `Question ${current + 1}/${normalized.questions.length}: ${question.label}`));
	add("");
	add(theme.fg("accent", theme.bold("Question")));
	appendIndented(lines, renderMarkdown(question.prompt, width, theme, (value) => theme.bold(value)), width);
	if (question.required) add(theme.fg("warning", "*required"));
	appendMarkdownSection(lines, "Details", question.body, width, theme);
	appendMarkdownSection(lines, "Context", question.context, width, theme);
	appendMarkdownSection(lines, "Recommendation", question.recommendation, width, theme, (value) => theme.fg("success", value));
	appendMarkdownSection(lines, "Caveats / tradeoffs", question.caveats, width, theme, (value) => theme.fg("warning", value));

	if (question.type === "text") {
		add("");
		add(theme.fg("accent", theme.bold("Answer")));
		if (question.placeholder && !state.text.get(question.id)) appendIndented(lines, renderMarkdown(question.placeholder, width, theme, (value) => theme.fg("dim", value)), width);
		const editorStart = lines.length;
		appendIndented(lines, editorLines, width, "  ");
		editorRegion = { start: editorStart, end: Math.max(editorStart, lines.length - 1), indent: 2 };
		activeStart = editorStart + editorCursorLine(editorLines);
		activeEnd = activeStart;
		if (editingKind !== "text") add(theme.fg("dim", `Editor paused; type to resume, ${keyText("tui.select.cancel")} again to cancel.`));
	} else {
		add("");
		add(theme.fg("accent", theme.bold(question.type === "radio" ? "Options" : "Options (choose any that apply)")));
		for (const [index, option] of question.options.entries()) {
			const optionStart = lines.length;
			const selected = isOptionSelected(state, question, index);
			const marker = question.type === "radio" ? (selected ? "◉" : "○") : selected ? "☑" : "☐";
			const head = `${index === cursor ? "❯" : " "} ${marker} ${index + 1}. ${option.label}${option.recommended ? " (recommended)" : ""}`;
			const headColor = index === cursor ? "accent" : selected ? "success" : "muted";
			lines.push(...wrapText(head, width, { formatLine: (line) => theme.fg(headColor, line) }));
			if (option.description) appendIndented(lines, renderMarkdown(option.description, Math.max(1, width - 4), theme), width, "    ");
			if (option.details) appendIndented(lines, renderMarkdown(option.details, Math.max(1, width - 4), theme, (value) => theme.fg("muted", value)), width, "    ");
			if (option.note) appendIndented(lines, renderMarkdown(`Presenter note: ${option.note}`, Math.max(1, width - 4), theme, (value) => theme.fg("warning", value)), width, "    ");
			const userNote = optionNote(state, question.id, index);
			if (userNote && !(editingKind === "note" && index === cursor)) {
				appendIndented(lines, renderMarkdown(`Your note: ${userNote}`, Math.max(1, width - 4), theme, (value) => theme.fg("text", value)), width, "    ");
			}
			if (editingKind === "note" && index === cursor) {
				add(theme.fg("accent", "    Your note:"));
				const editorStart = lines.length;
				appendIndented(lines, editorLines, width, "    ");
				editorRegion = { start: editorStart, end: Math.max(editorStart, lines.length - 1), indent: 4 };
				activeStart = editorStart + editorCursorLine(editorLines);
				activeEnd = activeStart;
			} else if (index === cursor) {
				activeStart = optionStart;
				activeEnd = Math.max(optionStart, lines.length - 1);
			}
			optionRegions.push({ index, start: optionStart, end: Math.max(optionStart, lines.length - 1) });
		}
		if (question.allowOther) {
			const index = question.options.length;
			const custom = state.custom.get(question.id) ?? "";
			const selected = Boolean(custom.trim());
			const optionStart = lines.length;
			const marker = question.type === "radio" ? (selected ? "◉" : "○") : selected ? "☑" : "☐";
			lines.push(...wrapText(`${index === cursor ? "❯" : " "} ${marker} ${index + 1}. Other / custom answer`, width, {
				formatLine: (line) => theme.fg(index === cursor ? "accent" : "muted", line),
			}));
			if (custom && editingKind !== "other") appendIndented(lines, renderMarkdown(custom, Math.max(1, width - 4), theme), width, "    ");
			if (editingKind === "other" && index === cursor) {
				add(theme.fg("accent", "    Custom answer:"));
				const editorStart = lines.length;
				appendIndented(lines, editorLines, width, "    ");
				editorRegion = { start: editorStart, end: Math.max(editorStart, lines.length - 1), indent: 4 };
				activeStart = editorStart + editorCursorLine(editorLines);
				activeEnd = activeStart;
			} else if (index === cursor) {
				activeStart = optionStart;
				activeEnd = Math.max(optionStart, lines.length - 1);
			}
			optionRegions.push({ index, start: optionStart, end: Math.max(optionStart, lines.length - 1) });
		}
	}

	if (showHelp) lines.push(...renderHelp(width, theme));
	add("");
	const moveKeys = `${keyText("tui.select.up")}/${keyText("tui.select.down")}`;
	const confirmKey = keyText("tui.select.confirm");
	const cancelKey = keyText("tui.select.cancel");
	const pageKeys = `${keyText("tui.select.pageUp")}/${keyText("tui.select.pageDown")}`;
	const nav = question.type === "checkbox" ? `${moveKeys} move • Space toggle • ${confirmKey} next • N note` : question.type === "radio" ? `${moveKeys} move • ${confirmKey} select • N note` : `${confirmKey} next • ${keyText("tui.input.newLine")} newline`;
	add(theme.fg("dim", `${nav} • Tab navigate • ←→ outside editor • ${pageKeys} scroll • Ctrl+H guide • ${cancelKey}/Ctrl+C cancel`));
	add(theme.fg("accent", "─".repeat(width)));
	return { lines, activeStart, activeEnd, optionRegions, editorRegion };
}

export interface SubmitViewInput {
	normalized: NormalizedRichAskInput;
	state: RichFormState;
	showHelp: boolean;
	allRequiredAnswered: boolean;
	editorLines: string[];
	editingKind: EditingKind;
	width: number;
	theme: Theme;
}

export function renderSubmitScreen(input: SubmitViewInput): RenderedScreen {
	const { normalized, state, theme } = input;
	const width = Math.max(1, input.width);
	const lines: string[] = [];
	const add = (line = "") => lines.push(widthSafe(line, width));
	add(theme.fg("accent", "─".repeat(width)));
	add(theme.fg("accent", theme.bold("Review & submit")));
	add("");

	for (const question of normalized.questions) {
		add(theme.fg("accent", question.label));
		lines.push(...wrapText(question.prompt, width, { prefix: "Q: " }));
		if (question.type === "text") {
			lines.push(...wrapText(state.text.get(question.id) || "(empty)", width, { prefix: "A: ", formatLine: (line) => theme.fg(line === "(empty)" ? "warning" : "success", line) }));
		} else {
			const indexes = question.type === "radio"
				? state.radio.get(question.id)?.optionIndex === undefined ? [] : [state.radio.get(question.id)?.optionIndex as number]
				: [...(state.checks.get(question.id) ?? [])].sort((left, right) => left - right);
			if (indexes.length === 0 && !state.custom.get(question.id)) add(theme.fg("warning", "A: (none selected)"));
			for (const index of indexes) {
				const option = question.options[index];
				if (!option) continue;
				lines.push(...wrapText(`${option.label} [${optionValue(option)}]`, width, { prefix: "A: ", formatLine: (line) => theme.fg("success", line) }));
				const note = optionNote(state, question.id, index);
				if (note) lines.push(...wrapText(note, width, { prefix: "   Note: ", formatLine: (line) => theme.fg("text", line) }));
			}
			const custom = state.custom.get(question.id);
			if (custom) lines.push(...wrapText(custom, width, { prefix: "A: Other: ", formatLine: (line) => theme.fg("success", line) }));
			const selected = new Set(indexes);
			for (const [index, option] of question.options.entries()) {
				const note = optionNote(state, question.id, index);
				if (!note || selected.has(index)) continue;
				lines.push(...wrapText(`${option.label} [${optionValue(option)}]: ${note}`, width, {
					prefix: "Note on unselected option: ",
					formatLine: (line) => theme.fg("warning", line),
				}));
			}
		}
		add("");
	}

	add(theme.fg("accent", theme.bold("Additional freeform text (optional)")));
	lines.push(...wrapText("Add nuance, constraints, corrections, or extra instructions.", width, { formatLine: (line) => theme.fg("muted", line) }));
	const editorStart = lines.length;
	appendIndented(lines, input.editorLines, width, "  ");
	const editorRegion = { start: editorStart, end: Math.max(editorStart, lines.length - 1), indent: 2 };
	const activeStart = editorStart + editorCursorLine(input.editorLines);
	add("");
	if (!input.allRequiredAnswered) {
		const missing = normalized.questions.filter((question) => question.required && !(
			question.type === "text" ? state.text.get(question.id)?.trim() : question.type === "radio" ? state.radio.has(question.id) : (state.checks.get(question.id)?.size ?? 0) > 0 || state.custom.get(question.id)?.trim()
		)).map((question) => question.label).join(", ");
		add(theme.fg("warning", `Required unanswered: ${missing}`));
	} else add(theme.fg("success", `Press ${keyText("tui.input.submit")} to submit.`));
	const activeEnd = Math.max(activeStart, lines.length - 1);
	if (input.showHelp) lines.push(...renderHelp(width, theme));
	add(theme.fg("dim", `${keyText("tui.input.newLine")} newline • ${keyText("tui.input.submit")} submit • Shift+Tab edit answers • ${keyText("tui.select.pageUp")}/${keyText("tui.select.pageDown")} scroll • ${keyText("tui.select.cancel")}/Ctrl+C cancel`));
	add(theme.fg("accent", "─".repeat(width)));
	return { lines, activeStart, activeEnd, optionRegions: [], editorRegion };
}
