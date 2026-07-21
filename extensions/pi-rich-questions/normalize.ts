import type { NormalizedQuestion, NormalizedRichAskInput, RichAskInput, RichOption } from "./types.js";

export function cleanId(text: string): string {
	const id = String(text ?? "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, 80);
	return id || "question";
}

export function optionValue(option: RichOption): string {
	return option.value ?? option.label;
}

export function normalize(input: RichAskInput): NormalizedRichAskInput {
	const used = new Set<string>();
	const questions = (Array.isArray(input.questions) ? input.questions : []).map((question, index) => {
		let id = cleanId(question.id || question.label || question.prompt || `question_${index + 1}`);
		let suffix = 2;
		while (used.has(id)) id = `${id}_${suffix++}`;
		used.add(id);

		const options = (Array.isArray(question.options) ? question.options : []).filter(
			(option): option is RichOption => Boolean(option && typeof option.label === "string" && option.label.trim()),
		);

		return {
			...question,
			id,
			label: (question.label || `Q${index + 1}`).trim(),
			options,
			allowOther: question.type === "text" ? false : question.allowOther !== false,
			required: question.required !== false,
		} satisfies NormalizedQuestion;
	});

	return { title: input.title, description: input.description, questions };
}

export function findOptionIndex(question: NormalizedQuestion, candidate: string): number {
	return question.options.findIndex((option) => optionValue(option) === candidate || option.label === candidate);
}
