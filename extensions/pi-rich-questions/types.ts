export type QuestionType = "radio" | "checkbox" | "text";

export interface RichOption {
	value?: string;
	label: string;
	description?: string;
	details?: string;
	note?: string;
	recommended?: boolean;
}

export interface RichQuestion {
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

export interface NormalizedQuestion extends RichQuestion {
	label: string;
	options: RichOption[];
	allowOther: boolean;
	required: boolean;
}

export interface RichAskInput {
	title?: string;
	description?: string;
	questions: RichQuestion[];
}

export interface RichOptionAnswerNote {
	optionIndex: number;
	value: string;
	label: string;
	note: string;
}

export interface RichAnswer {
	id: string;
	type: QuestionType;
	value: string | string[];
	wasCustom: boolean;
	selectedOptionIndexes?: number[];
	customValue?: string;
	optionNotes?: RichOptionAnswerNote[];
}

export interface RichFormResult {
	title?: string;
	description?: string;
	questions: NormalizedQuestion[];
	answers: RichAnswer[];
	additionalText?: string;
	cancelled: boolean;
}

export interface NormalizedRichAskInput {
	title?: string;
	description?: string;
	questions: NormalizedQuestion[];
}
