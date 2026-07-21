import { optionValue } from "./normalize.js";
import type { NormalizedQuestion, RichAnswer, RichFormResult } from "./types.js";

function appendField(lines: string[], name: string, value: string | undefined, indent = ""): void {
	if (!value?.trim()) return;
	const normalized = value.replace(/\r\n?/g, "\n");
	const [first, ...rest] = normalized.split("\n");
	lines.push(`${indent}${name}: ${first}`);
	for (const line of rest) lines.push(`${indent}  ${line}`);
}

function selectedIndexes(answer: RichAnswer): Set<number> {
	return new Set(answer.selectedOptionIndexes ?? []);
}

function optionUserNote(answer: RichAnswer, optionIndex: number): string | undefined {
	return answer.optionNotes?.find((note) => note.optionIndex === optionIndex)?.note;
}

function appendPresentedOptions(lines: string[], question: NormalizedQuestion, answer: RichAnswer): void {
	lines.push("Presented options:");
	if (question.options.length === 0 && !question.allowOther) {
		lines.push("  (none; freeform question)");
	}
	const selected = selectedIndexes(answer);
	for (const [index, option] of question.options.entries()) {
		lines.push(`  ${index + 1}. ${option.label}`);
		lines.push(`     Value: ${optionValue(option)}`);
		lines.push(`     Selected: ${selected.has(index) ? "yes" : "no"}`);
		lines.push(`     Recommended: ${option.recommended ? "yes" : "no"}`);
		appendField(lines, "Description", option.description, "     ");
		appendField(lines, "Details", option.details, "     ");
		appendField(lines, "Presented note", option.note, "     ");
		appendField(lines, "User note", optionUserNote(answer, index), "     ");
	}
	if (question.allowOther) {
		lines.push(`  ${question.options.length + 1}. Other / custom answer`);
		lines.push(`     Selected: ${answer.wasCustom ? "yes" : "no"}`);
		appendField(lines, "Custom value", answer.customValue, "     ");
	}
}

function appendSelectedAnswer(lines: string[], question: NormalizedQuestion, answer: RichAnswer): void {
	lines.push("Selected answer:");
	if (question.type === "text") {
		const text = String(answer.value ?? "");
		appendField(lines, "Text", text.trim() ? text : "(empty)", "  ");
		return;
	}

	const indexes = answer.selectedOptionIndexes ?? [];
	if (indexes.length === 0 && !answer.customValue) {
		lines.push("  (none selected)");
		return;
	}
	for (const index of indexes) {
		const option = question.options[index];
		if (!option) continue;
		lines.push(`  - Label: ${option.label}`);
		lines.push(`    Value: ${optionValue(option)}`);
		appendField(lines, "User note", optionUserNote(answer, index), "    ");
	}
	if (answer.customValue) {
		lines.push("  - Custom answer: yes");
		appendField(lines, "Value", answer.customValue, "    ");
	}
}

export function formatRichAnswers(result: RichFormResult): string {
	const lines: string[] = [];
	if (result.title) lines.push(`Form: ${result.title}`);
	appendField(lines, "Form context", result.description);
	if (lines.length) lines.push("");

	for (const [index, question] of result.questions.entries()) {
		const answer = result.answers.find((candidate) => candidate.id === question.id) ?? {
			id: question.id,
			type: question.type,
			value: question.type === "checkbox" ? [] : "",
			wasCustom: false,
		};
		lines.push(`Question ${index + 1} (${question.id})`);
		lines.push(`Type: ${question.type}`);
		appendField(lines, "Q", question.prompt);
		appendField(lines, "Details", question.body);
		appendField(lines, "Context", question.context);
		appendField(lines, "Recommendation", question.recommendation);
		appendField(lines, "Caveats / tradeoffs", question.caveats);
		appendPresentedOptions(lines, question, answer);
		appendSelectedAnswer(lines, question, answer);
		lines.push("");
	}

	if (result.additionalText?.trim()) {
		lines.push("Additional notes:");
		lines.push(result.additionalText.trim());
		lines.push("");
	}
	return lines.join("\n").trim();
}
