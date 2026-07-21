import { Type } from "typebox";
import type { QuestionType } from "./types.js";

export const OptionSchema = Type.Object({
	value: Type.Optional(Type.String({ description: "Stable value returned when selected. Defaults to label." })),
	label: Type.String({ description: "Short option label. Do not put all details here." }),
	description: Type.Optional(Type.String({ description: "Full option explanation. Preserve recommendations, caveats, tradeoffs, and details." })),
	details: Type.Optional(Type.String({ description: "Additional multiline details for this option." })),
	note: Type.Optional(Type.String({ description: "Optional presenter note shown with this option. The user may add a separate response note interactively." })),
	recommended: Type.Optional(Type.Boolean({ description: "Whether this option is recommended." })),
});

export const QuestionSchema = Type.Object({
	id: Type.String({ description: "Unique identifier for this question" }),
	type: Type.Unsafe<QuestionType>({
		type: "string",
		enum: ["radio", "checkbox", "text"],
		description: "radio = single choice, checkbox = multiple choices, text = freeform answer",
	}),
	label: Type.Optional(Type.String({ description: "Short navigation label only. Must not replace the full prompt." })),
	prompt: Type.String({ description: "The full question, verbatim or detail-preserving. Multi-line Markdown is allowed." }),
	body: Type.Optional(Type.String({ description: "Full explanation before/after the question. Markdown is allowed; preserve details." })),
	context: Type.Optional(Type.String({ description: "Important context needed to answer. Markdown is allowed; preserve details." })),
	recommendation: Type.Optional(Type.String({ description: "Recommendation or default choice, if any, with rationale." })),
	caveats: Type.Optional(Type.String({ description: "Caveats, constraints, risks, or tradeoffs relevant to the decision." })),
	options: Type.Optional(Type.Array(OptionSchema, { description: "Options echoed in full in the answer record, including stable values and selection state." })),
	allowOther: Type.Optional(Type.Boolean({ description: "Show an Other/custom answer field. Default true for radio/checkbox." })),
	required: Type.Optional(Type.Boolean({ description: "Whether an answer is required. Default true." })),
	placeholder: Type.Optional(Type.String({ description: "Placeholder for text/custom answer editor" })),
	default: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())], { description: "Default answer(s), matched against stable values or labels." })),
});

export const RichAskParams = Type.Object({
	title: Type.Optional(Type.String({ description: "Form title" })),
	description: Type.Optional(Type.String({ description: "Detailed form-level instructions in Markdown or plain text." })),
	questions: Type.Array(QuestionSchema, { description: "Detailed questions to ask. Preserve full context and option details." }),
});
