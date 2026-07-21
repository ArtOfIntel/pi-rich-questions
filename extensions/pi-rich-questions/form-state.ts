import { findOptionIndex, optionValue } from "./normalize.js";
import type { NormalizedQuestion, RichAnswer, RichOptionAnswerNote } from "./types.js";

export interface RadioSelection {
	optionIndex?: number;
	value: string;
	label: string;
	wasCustom: boolean;
}

export interface RichFormState {
	radio: Map<string, RadioSelection>;
	checks: Map<string, Set<number>>;
	custom: Map<string, string>;
	text: Map<string, string>;
	optionNotes: Map<string, Map<number, string>>;
	additionalText: string;
}

export function createFormState(questions: NormalizedQuestion[]): RichFormState {
	const state: RichFormState = {
		radio: new Map(),
		checks: new Map(),
		custom: new Map(),
		text: new Map(),
		optionNotes: new Map(),
		additionalText: "",
	};

	for (const question of questions) {
		state.optionNotes.set(question.id, new Map());
		if (question.type === "checkbox") {
			const selected = new Set<number>();
			for (const value of Array.isArray(question.default) ? question.default : []) {
				const index = findOptionIndex(question, value);
				if (index >= 0) selected.add(index);
			}
			state.checks.set(question.id, selected);
		} else if (question.type === "text" && typeof question.default === "string") {
			state.text.set(question.id, question.default);
		} else if (question.type === "radio" && typeof question.default === "string") {
			const index = findOptionIndex(question, question.default);
			if (index >= 0) {
				const option = question.options[index];
				state.radio.set(question.id, { optionIndex: index, value: optionValue(option), label: option.label, wasCustom: false });
			}
		}
	}
	return state;
}

export function isAnswered(state: RichFormState, question: NormalizedQuestion): boolean {
	if (question.type === "text") return Boolean(state.text.get(question.id)?.trim());
	if (question.type === "radio") return state.radio.has(question.id);
	return Boolean((state.checks.get(question.id)?.size ?? 0) > 0 || state.custom.get(question.id)?.trim());
}

export function allRequiredAnswered(state: RichFormState, questions: NormalizedQuestion[]): boolean {
	return questions.every((question) => !question.required || isAnswered(state, question));
}

export function setRadioOption(state: RichFormState, question: NormalizedQuestion, optionIndex: number): void {
	const option = question.options[optionIndex];
	if (!option) return;
	state.radio.set(question.id, { optionIndex, value: optionValue(option), label: option.label, wasCustom: false });
	state.custom.delete(question.id);
}

export function setRadioCustom(state: RichFormState, question: NormalizedQuestion, value: string): void {
	const trimmed = value.trim();
	if (!trimmed) {
		const existing = state.radio.get(question.id);
		if (existing?.wasCustom) state.radio.delete(question.id);
		state.custom.delete(question.id);
		return;
	}
	state.custom.set(question.id, trimmed);
	state.radio.set(question.id, { value: trimmed, label: trimmed, wasCustom: true });
}

export function toggleCheckboxOption(state: RichFormState, question: NormalizedQuestion, optionIndex: number): void {
	const selected = state.checks.get(question.id) ?? new Set<number>();
	if (selected.has(optionIndex)) selected.delete(optionIndex);
	else selected.add(optionIndex);
	state.checks.set(question.id, selected);
}

export function optionNote(state: RichFormState, questionId: string, optionIndex: number): string {
	return state.optionNotes.get(questionId)?.get(optionIndex) ?? "";
}

export function setOptionNote(state: RichFormState, questionId: string, optionIndex: number, note: string): void {
	const notes = state.optionNotes.get(questionId) ?? new Map<number, string>();
	if (note.trim()) notes.set(optionIndex, note);
	else notes.delete(optionIndex);
	state.optionNotes.set(questionId, notes);
}

function answerNotes(state: RichFormState, question: NormalizedQuestion): RichOptionAnswerNote[] | undefined {
	const notes = state.optionNotes.get(question.id);
	if (!notes) return undefined;
	const result = [...notes.entries()]
		.filter(([index, note]) => Boolean(question.options[index] && note.trim()))
		.sort(([left], [right]) => left - right)
		.map(([optionIndex, note]) => ({
			optionIndex,
			value: optionValue(question.options[optionIndex]),
			label: question.options[optionIndex].label,
			note: note.trim(),
		}));
	return result.length ? result : undefined;
}

export function buildAnswers(state: RichFormState, questions: NormalizedQuestion[]): RichAnswer[] {
	return questions.map((question) => {
		const notes = answerNotes(state, question);
		if (question.type === "text") {
			return { id: question.id, type: question.type, value: state.text.get(question.id) ?? "", wasCustom: true, optionNotes: notes };
		}
		if (question.type === "radio") {
			const selected = state.radio.get(question.id);
			return {
				id: question.id,
				type: question.type,
				value: selected?.value ?? "",
				wasCustom: selected?.wasCustom ?? false,
				selectedOptionIndexes: selected?.optionIndex === undefined ? [] : [selected.optionIndex],
				customValue: selected?.wasCustom ? selected.value : undefined,
				optionNotes: notes,
			};
		}

		const indexes = [...(state.checks.get(question.id) ?? new Set<number>())].sort((left, right) => left - right);
		const values = indexes.map((index) => optionValue(question.options[index]));
		const customValue = state.custom.get(question.id)?.trim();
		if (customValue) values.push(customValue);
		return {
			id: question.id,
			type: question.type,
			value: values,
			wasCustom: Boolean(customValue),
			selectedOptionIndexes: indexes,
			customValue,
			optionNotes: notes,
		};
	});
}
