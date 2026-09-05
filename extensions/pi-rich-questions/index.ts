import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { BorderedLoader } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { promptExtractionConfig } from "./config-ui.js";
import {
	createBroadFallbackQuestion,
	lastAssistantText,
	resolveExtractionAttempts,
	runExtractionAttempts,
} from "./extraction.js";
import {
	inheritExtractionConfig,
	loadExtractionConfig,
	saveExtractionConfig,
	type ExtractionConfig,
} from "./extraction-config.js";
import { formatRichAnswers } from "./format.js";
import { runRichForm } from "./form.js";
import { RichAskParams } from "./schema.js";
import type { RichAskInput, RichFormResult } from "./types.js";

const TOOL_DESCRIPTION = `Ask the user detailed interactive questions without losing context. Supports radio, checkbox, text, custom/Other answers, per-option response notes, Markdown, and multiline prompts/options/answers.

Use this instead of a concise question tool when the question has explanations, recommendations, caveats, tradeoffs, or long option descriptions. Do not summarize detailed questions into short labels; put complete detail in prompt/body/context/options[].description/options[].details. Every presented option and the selected answer are returned in the model-facing result.`;

function modeError(mode: string): string {
	return `Error: ask_rich_questions requires Pi TUI mode; current mode is ${mode}. Run Pi interactively to answer this form.`;
}

function configDescription(config: ExtractionConfig): string {
	return config.mode === "inherit"
		? "the session model with low extraction thinking"
		: `${config.provider}/${config.model}:${config.thinkingLevel}`;
}

async function chooseAndSaveConfig(ctx: ExtensionContext, firstRun: boolean): Promise<ExtractionConfig | null> {
	const config = await promptExtractionConfig(ctx, firstRun);
	if (!config) return null;
	try {
		saveExtractionConfig(config);
	} catch (error) {
		ctx.ui.notify(`Could not save Pi Rich Questions settings: ${(error as Error).message}`, "error");
		return null;
	}
	ctx.ui.notify(`Question extraction now uses ${configDescription(config)}`, "info");
	return config;
}

export default function richQuestions(pi: ExtensionAPI) {
	pi.registerTool({
		name: "ask_rich_questions",
		label: "Pi Rich Questions",
		description: TOOL_DESCRIPTION,
		promptSnippet: "Ask detailed interactive questions while preserving full context, caveats, recommendations, option details, and all presented choices",
		promptGuidelines: [
			"Use ask_rich_questions for complex decisions where the user needs full context, recommendations, caveats, or tradeoffs, and when an interactive form clearly makes answering easier.",
			"Avoid ask_rich_questions for tiny low-stakes clarifications where plain text is simpler.",
			"When using ask_rich_questions, use label only for navigation and put complete text in prompt/body/context.",
			"For ask_rich_questions options, keep labels short but preserve full explanations in description/details and stable machine-readable values in value.",
			"ask_rich_questions supports multiline answers and per-option user notes; use text questions when a nuanced answer is likely.",
		],
		parameters: RichAskParams,
		constrainedSampling: {
			type: "json_schema",
			strict: "prefer",
		},
		executionMode: "sequential",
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

	pi.registerCommand("rich-questions", {
		description: "Open questions from the last assistant response, or ask the agent for a demo in an empty session",
		getArgumentCompletions: (prefix) => ["config", "reset"]
			.filter((value) => value.startsWith(prefix.trim().toLowerCase()))
			.map((value) => ({ value, label: value })),
		handler: async (args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify(`/rich-questions requires Pi TUI mode; current mode is ${ctx.mode}`, "error");
				return;
			}

			const action = args.trim().toLowerCase();
			if (action === "config") {
				await chooseAndSaveConfig(ctx, false);
				return;
			}
			if (action === "reset") {
				try {
					saveExtractionConfig(inheritExtractionConfig());
					ctx.ui.notify("Question extraction now uses the session model with low extraction thinking", "info");
				} catch (error) {
					ctx.ui.notify(`Could not save Pi Rich Questions settings: ${(error as Error).message}`, "error");
				}
				return;
			}
			if (action) {
				ctx.ui.notify("Usage: /rich-questions [config|reset]", "error");
				return;
			}

			const source = lastAssistantText(ctx);
			if (!source) {
				const showDemo = await ctx.ui.confirm(
					"Try Pi Rich Questions?",
					"There is no completed assistant response to open yet. Would you like to see a short demo?",
				);
				if (!showDemo) {
					ctx.ui.notify("Tip: run /rich-questions after an assistant response to answer it in a rich form.", "info");
					return;
				}

				pi.sendUserMessage("demo pi-rich-questions");
				return;
			}

			let config = loadExtractionConfig();
			if (!config) {
				config = await chooseAndSaveConfig(ctx, true) ?? undefined;
				if (!config) {
					ctx.ui.notify("Cancelled", "info");
					return;
				}
			}

			const resolution = await resolveExtractionAttempts(ctx, config, pi.getThinkingLevel());
			if (resolution.warning) ctx.ui.notify(resolution.warning, "warning");
			const primary = resolution.attempts[0];

			const extracted = primary
				? await ctx.ui.custom<RichAskInput | null>((tui, theme, _keybindings, done) => {
					const thinkingLabel = primary.thinking ? `:${primary.thinking}` : ":off";
					const loader = new BorderedLoader(tui, theme, `Extracting detailed questions using ${primary.model.provider}/${primary.model.id}${thinkingLabel}...`);
					loader.onAbort = () => done(null);
					runExtractionAttempts(ctx, resolution, source, {
						signal: loader.signal,
						onRetry: (attempt) => ctx.ui.notify(
							`Configured extraction failed; retrying with session model ${attempt.model.provider}/${attempt.model.id}`,
							"warning",
						),
						onFailure: () => ctx.ui.notify("Extraction failed; using broad fallback question", "warning"),
					}).then((result) => {
						done(result);
					}).catch((error) => {
						ctx.ui.notify(`Extraction failed: ${(error as Error).message}; using broad fallback question`, "warning");
						done(createBroadFallbackQuestion(source, (error as Error).message));
					});
					return loader;
				})
				: createBroadFallbackQuestion(source, "no authenticated configured or session model");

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
