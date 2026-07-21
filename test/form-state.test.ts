import { describe, expect, test } from "bun:test";
import { allRequiredAnswered, buildAnswers, createFormState, setOptionNote, setRadioCustom, setRadioOption, toggleCheckboxOption } from "../extensions/pi-rich-questions/form-state.js";
import { normalize } from "../extensions/pi-rich-questions/normalize.js";

describe("form state", () => {
	test("initializes and validates radio, checkbox, and text defaults", () => {
		const { questions } = normalize({ questions: [
			{ id: "r", type: "radio", prompt: "R", options: [{ label: "A", value: "a" }], default: "a" },
			{ id: "c", type: "checkbox", prompt: "C", options: [{ label: "B", value: "b" }], default: ["b"] },
			{ id: "t", type: "text", prompt: "T", default: "text" },
		] });
		const state = createFormState(questions);
		expect(allRequiredAnswered(state, questions)).toBe(true);
		expect(buildAnswers(state, questions).map((answer) => answer.value)).toEqual(["a", ["b"], "text"]);
	});

	test("preserves stable selections, custom values, and option notes separately", () => {
		const { questions } = normalize({ questions: [
			{ id: "r", type: "radio", prompt: "R", options: [{ label: "Alpha", value: "a" }, { label: "Beta", value: "b" }] },
			{ id: "c", type: "checkbox", prompt: "C", options: [{ label: "One", value: "1" }] },
		] });
		const state = createFormState(questions);
		setRadioOption(state, questions[0], 1);
		setOptionNote(state, "r", 1, "because beta");
		toggleCheckboxOption(state, questions[1], 0);
		state.custom.set("c", "another");
		const answers = buildAnswers(state, questions);
		expect(answers[0].value).toBe("b");
		expect(answers[0].selectedOptionIndexes).toEqual([1]);
		expect(answers[0].optionNotes?.[0]).toMatchObject({ value: "b", label: "Beta", note: "because beta" });
		expect(answers[1].value).toEqual(["1", "another"]);
		expect(answers[1].customValue).toBe("another");
	});

	test("radio custom answers replace predefined selections", () => {
		const { questions } = normalize({ questions: [{ id: "r", type: "radio", prompt: "R", options: [{ label: "A", value: "a" }] }] });
		const state = createFormState(questions);
		setRadioOption(state, questions[0], 0);
		setRadioCustom(state, questions[0], "custom");
		expect(buildAnswers(state, questions)[0]).toMatchObject({ value: "custom", customValue: "custom", selectedOptionIndexes: [], wasCustom: true });
	});
});
