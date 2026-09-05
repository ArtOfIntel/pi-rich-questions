import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createFormState, setOptionNote, setRadioOption } from "../extensions/pi-rich-questions/form-state.js";
import { renderQuestionScreen, renderSubmitScreen } from "../extensions/pi-rich-questions/form-view.js";
import { normalize } from "../extensions/pi-rich-questions/normalize.js";

const theme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	italic: (text: string) => text,
	strikethrough: (text: string) => text,
	underline: (text: string) => text,
} as any;

describe("form view", () => {
	test("renders Markdown-rich fields, presenter notes, and user option notes", () => {
		const normalized = normalize({
			title: "# Form",
			description: "- intro",
			questions: [{
				id: "choice",
				type: "radio",
				prompt: "Choose **one**",
				body: "```text\nbody\n```",
				context: "> context",
				recommendation: "Use [Alpha](https://example.test)",
				caveats: "- risk",
				options: [{ label: "Alpha", value: "a", description: "**Fast**", details: "- detail", note: "owner approval" }],
			}],
		});
		const state = createFormState(normalized.questions);
		setRadioOption(state, normalized.questions[0], 0);
		setOptionNote(state, "choice", 0, "my rationale");
		const screen = renderQuestionScreen({ normalized, state, current: 0, cursor: 0, editingKind: null, showHelp: false, editorLines: [""], width: 40, theme });
		const text = screen.lines.join("\n");
		expect(text).toContain("Form");
		expect(text).toContain("intro");
		expect(text).toContain("body");
		expect(text).toContain("context");
		expect(text).toContain("Alpha");
		expect(text).toContain("owner approval");
		expect(text).toContain("my rationale");
		expect(screen.optionRegions).toHaveLength(2);
		expect(screen.optionRegions[0].start).toBeLessThanOrEqual(screen.optionRegions[0].end);
		expect(screen.lines.every((line) => visibleWidth(line) <= 40)).toBe(true);
	});

	test("review includes selected values plus notes on selected and unselected options", () => {
		const normalized = normalize({ questions: [{ id: "choice", type: "radio", prompt: "Choose", options: [{ label: "Alpha", value: "a" }, { label: "Beta", value: "b" }] }] });
		const state = createFormState(normalized.questions);
		setRadioOption(state, normalized.questions[0], 0);
		setOptionNote(state, "choice", 0, "selected reason");
		setOptionNote(state, "choice", 1, "why not beta");
		const screen = renderSubmitScreen({ normalized, state, showHelp: false, allRequiredAnswered: true, editorLines: [""], editingKind: "additional", width: 40, theme });
		const text = screen.lines.join("\n");
		expect(text).toContain("Alpha [a]");
		expect(text).toContain("Note: selected reason");
		expect(text).toContain("Note on unselected option:");
		expect(text).toContain("Beta [b]: why");
		expect(text).toContain("not beta");
		expect(screen.editorRegion).toBeDefined();
		expect(screen.optionRegions).toEqual([]);
	});
});
