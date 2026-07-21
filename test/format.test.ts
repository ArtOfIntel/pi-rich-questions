import { describe, expect, test } from "bun:test";
import { formatRichAnswers } from "../extensions/pi-rich-questions/format.js";
import { normalize } from "../extensions/pi-rich-questions/normalize.js";
import type { RichFormResult } from "../extensions/pi-rich-questions/types.js";

describe("formatRichAnswers", () => {
	test("returns every presented option, stable values, selection state, and notes", () => {
		const normalized = normalize({
			title: "Deployment",
			description: "Choose carefully.",
			questions: [{
				id: "target",
				type: "radio",
				prompt: "Where should we deploy?",
				options: [
					{ label: "Production", value: "prod", description: "Customer traffic", details: "Highest risk", note: "Needs approval", recommended: true },
					{ label: "Staging", value: "stage", description: "Internal validation" },
				],
			}],
		});
		const result: RichFormResult = {
			...normalized,
			cancelled: false,
			answers: [{
				id: "target",
				type: "radio",
				value: "stage",
				wasCustom: false,
				selectedOptionIndexes: [1],
				optionNotes: [{ optionIndex: 1, value: "stage", label: "Staging", note: "After smoke tests" }],
			}],
		};
		const text = formatRichAnswers(result);
		expect(text).toContain("1. Production");
		expect(text).toContain("Value: prod");
		expect(text).toContain("Selected: no");
		expect(text).toContain("Description: Customer traffic");
		expect(text).toContain("Details: Highest risk");
		expect(text).toContain("Presented note: Needs approval");
		expect(text).toContain("2. Staging");
		expect(text).toContain("Value: stage");
		expect(text).toContain("Selected: yes");
		expect(text).toContain("User note: After smoke tests");
		expect(text).toContain("Label: Staging");
	});

	test("formats checkbox, custom, text, and empty answers", () => {
		const normalized = normalize({ questions: [
			{ id: "features", type: "checkbox", prompt: "Features?", options: [{ label: "Logs", value: "logs" }, { label: "Metrics", value: "metrics" }] },
			{ id: "reason", type: "text", prompt: "Why?", required: false },
		] });
		const text = formatRichAnswers({ ...normalized, cancelled: false, answers: [
			{ id: "features", type: "checkbox", value: ["logs", "custom"], selectedOptionIndexes: [0], customValue: "custom", wasCustom: true },
			{ id: "reason", type: "text", value: "", wasCustom: true },
		] });
		expect(text).toContain("Selected: yes");
		expect(text).toContain("Selected: no");
		expect(text).toContain("Custom value: custom");
		expect(text).toContain("Text: (empty)");
	});

	test("echoes Other when it is the only presented option", () => {
		const normalized = normalize({ questions: [{ id: "custom", type: "radio", prompt: "Custom?", options: [], allowOther: true }] });
		const text = formatRichAnswers({ ...normalized, cancelled: false, answers: [{
			id: "custom",
			type: "radio",
			value: "hand written",
			wasCustom: true,
			customValue: "hand written",
			selectedOptionIndexes: [],
		}] });
		expect(text).toContain("1. Other / custom answer");
		expect(text).toContain("Selected: yes");
		expect(text).toContain("Custom value: hand written");
	});

	test("serializes whitespace-only text answers as explicitly empty", () => {
		const normalized = normalize({ questions: [{ id: "text", type: "text", prompt: "Text?", required: false }] });
		const text = formatRichAnswers({ ...normalized, cancelled: false, answers: [{ id: "text", type: "text", value: "  \n\t ", wasCustom: true }] });
		expect(text).toContain("Text: (empty)");
		expect(text).not.toContain("Text:   ");
	});
});
