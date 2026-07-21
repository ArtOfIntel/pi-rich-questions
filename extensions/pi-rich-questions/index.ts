import type { UserMessage } from "@earendil-works/pi-ai";
import { complete } from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { BorderedLoader } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import {
	createBroadFallbackQuestion,
	EXTRACTION_SYSTEM_PROMPT,
	lastAssistantText,
	parseExtraction,
	resolveExtractionThinking,
	selectExtractionModel,
} from "./extraction.js";
import { formatRichAnswers } from "./format.js";
import { runRichForm } from "./form.js";
import { RichAskParams } from "./schema.js";
import type { RichAskInput, RichFormResult } from "./types.js";

const TOOL_DESCRIPTION = `Ask the user detailed interactive questions without losing context. Supports radio, checkbox, text, custom/Other answers, per-option response notes, Markdown, and multiline prompts/options/answers.

Use this instead of a concise question tool when the question has explanations, recommendations, caveats, tradeoffs, or long option descriptions. Do not summarize detailed questions into short labels; put complete detail in prompt/body/context/options[].description/options[].details. Every presented option and the selected answer are returned in the model-facing result.`;

function modeError(mode: string): string {
	return `Error: ask_rich_questions requires Pi TUI mode; current mode is ${mode}. Run Pi interactively to answer this form.`;
}

export default function richQuestions(pi: ExtensionAPI) {
	pi.registerTool({
		name: "ask_rich_questions",
		label: "Ask Rich Questions",
		description: TOOL_DESCRIPTION,
		promptSnippet: "Ask detailed interactive questions while preserving full context, caveats, recommendations, option details, and all presented choices",
		promptGuidelines: [
			"Use ask_rich_questions for complex decisions where the user needs full context, recommendations, caveats, or tradeoffs, and when an interactive form clearly makes answering easier.",
			"Avoid ask_rich_questions for tiny low-stakes clarifications where plain text is simpler.",
			"When using ask_rich_questions, use label only for navigation and put complete text in prompt/body/context.",
			"For ask_rich_questions options, keep labels short but preserve full explanations in description/details and stable machine-readable values in value.",
			"ask_rich_questions supports multiline answers and per-option user notes; use text questions when a nuanced answer is likely.",
		],
		parameters: RichAskParams as any,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (ctx.mode !== "tui") {
				return { content: [{ type: "text", text: modeError(ctx.mode) }], details: { cancelled: true } };
			}
			const input = params as RichAskInput;
			if (!input.questions?.length) {
				return { content: [{ type: "text", text: "Error: no questions provided" }], details: { cancelled: true } };
			}
			const result = await runRichForm(ctx, input);
			if (result.cancelled) {
				return { content: [{ type: "text", text: "User cancelled the rich question form" }], details: result };
			}
			return { content: [{ type: "text", text: formatRichAnswers(result) }], details: result };
		},
		renderCall(args, theme) {
			const input = args as Partial<RichAskInput>;
			const count = input.questions?.length ?? 0;
			return new Text(`${theme.fg("toolTitle", theme.bold("ask_rich_questions"))} ${theme.fg("muted", `${count} detailed question${count === 1 ? "" : "s"}`)}`, 0, 0);
		},
		renderResult(result, _options, theme) {
			const details = result.details as RichFormResult | undefined;
			if (details?.cancelled) return new Text(theme.fg("warning", "Cancelled"), 0, 0);
			const text = result.content.find((content) => content.type === "text");
			return new Text(text?.type === "text" ? text.text : "", 0, 0);
		},
	});

	pi.registerCommand("answer-rich", {
		description: "Extract questions from the last assistant message without summarizing away detail",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify(`/answer-rich requires Pi TUI mode; current mode is ${ctx.mode}`, "error");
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
			if (!extractionSelection) ctx.ui.notify("No authenticated gpt-5.4-mini extraction model available; using broad fallback question", "warning");
			const extractionModel = extractionSelection?.model;
			const extractionAuth = extractionSelection?.auth;
			const extractionThinking = extractionModel ? resolveExtractionThinking(extractionModel) : undefined;

			const extracted = extractionModel && extractionAuth
				? await ctx.ui.custom<RichAskInput | null>((tui, theme, _keybindings, done) => {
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
						const response = await complete(
							extractionModel,
							{ systemPrompt: EXTRACTION_SYSTEM_PROMPT, messages: [userMessage] },
							{ apiKey: extractionAuth.apiKey, headers: extractionAuth.headers, env: extractionAuth.env, signal: loader.signal, reasoning: extractionThinking },
						);
						if (response.stopReason === "aborted") return null;
						const responseText = response.content
							.filter((content): content is { type: "text"; text: string } => content.type === "text")
							.map((content) => content.text)
							.join("\n");
						return parseExtraction(responseText) ?? createBroadFallbackQuestion(source, "model returned unusable JSON");
					};
					run().then(done).catch((error) => {
						ctx.ui.notify(`Extraction failed: ${(error as Error).message}; using broad fallback question`, "warning");
						done(createBroadFallbackQuestion(source, (error as Error).message));
					});
					return loader;
				})
				: createBroadFallbackQuestion(source, "no authenticated gpt-5.4-mini model");

			if (extracted === null) {
				ctx.ui.notify("Cancelled", "info");
				return;
			}
			if (!extracted.questions.length) {
				ctx.ui.notify("No questions found in the last assistant message", "info");
				return;
			}

			for (const question of extracted.questions) {
				if (![question.prompt, question.body, question.context, question.recommendation, question.caveats].some((text) => text && text.length > 160)) {
					question.context = `${question.context ? `${question.context}\n\n` : ""}Full original assistant message, preserved as fallback context:\n\n${source}`;
				}
			}

			const result = await runRichForm(ctx, extracted);
			if (result.cancelled) {
				ctx.ui.notify("Cancelled", "info");
				return;
			}
			const text = formatRichAnswers(result);
			if (!text.trim()) {
				ctx.ui.notify("No answers provided", "info");
				return;
			}
			pi.sendMessage({ customType: "rich-answers", content: `I answered your detailed questions as follows:\n\n${text}`, display: true }, { triggerTurn: true });
		},
	});
}
