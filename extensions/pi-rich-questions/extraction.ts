import {
	clampThinkingLevel,
	type Api,
	type AssistantMessage,
	type Context,
	type Model,
	type ModelThinkingLevel,
	type ThinkingLevel,
	type UserMessage,
} from "@earendil-works/pi-ai";
import { keyText, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Check } from "typebox/value";
import type { ExtractionConfig } from "./extraction-config.js";
import { RichAskParams } from "./schema.js";
import type { RichAskInput } from "./types.js";

export const EXTRACTION_THINKING_LEVEL = "low" as const;

export interface ExtractionAttempt {
	model: Model<Api>;
	thinking?: ThinkingLevel;
	source: "configured" | "session";
}

export interface ExtractionAttempts {
	attempts: ExtractionAttempt[];
	warning?: string;
	fallback?: () => Promise<ExtractionAttempt | undefined>;
}

export interface ExtractionRunOptions {
	signal?: AbortSignal;
	onRetry?: (attempt: ExtractionAttempt) => void;
	onFailure?: () => void;
}

export const EXTRACTION_SYSTEM_PROMPT = `You extract answerable questions from an assistant message for an interactive TUI.

Return ONLY a JSON object:
{
  "title": "optional short title",
  "description": "optional full introductory text copied/preserved from the assistant message",
  "questions": [
    {
      "id": "stable_snake_case_id",
      "type": "radio | checkbox | text",
      "label": "short navigation label only",
      "prompt": "FULL question text. Preserve exact wording and line breaks when possible.",
      "body": "FULL surrounding explanation that is needed to answer. Copy/preserve detail; do not summarize.",
      "context": "Any additional relevant context copied/preserved from nearby text.",
      "recommendation": "Recommendation/default and rationale, if present.",
      "caveats": "Constraints, caveats, risks, or tradeoffs, if present.",
      "options": [
        {
          "label": "short label",
          "value": "stable value, optional",
          "description": "FULL option explanation copied/preserved. Do not compress to one sentence.",
          "details": "Additional option details/tradeoffs/caveats copied/preserved.",
          "note": "Any distinct note attached to this option.",
          "recommended": false
        }
      ],
      "allowOther": true,
      "required": true
    }
  ]
}

Critical rules:
- Prefer calling the submit_questions tool with the extracted form. If tool calling is unavailable, return the same object as JSON text.
- Preserve details. This extension exists because summaries are harmful.
- The visible prompt/body/context/option descriptions must be detailed enough that the user never needs the original message.
- Prefer copying verbatim spans from the assistant message over paraphrasing.
- Use label only for navigation; never use it as the main user-facing question.
- Extract all questions requiring user input, in order.
- If a question clearly asks for one choice, use radio. If it asks for multiple choices, use checkbox. Otherwise use text.
- Include concrete options only when the assistant message offers them.
- Preserve recommendations, caveats, explanations, default suggestions, and tradeoffs.
- If no questions are found, return {"questions":[]}.
`;

export const EXTRACTION_TOOL = {
	name: "submit_questions",
	description: "Submit every detailed, answerable question extracted from the assistant message.",
	parameters: RichAskParams,
	constrainedSampling: {
		type: "json_schema" as const,
		strict: "prefer" as const,
	},
};

function normalizeExtraction(value: unknown): RichAskInput | null {
	if (!Check(RichAskParams, value)) return null;
	const input = value as RichAskInput;
	return { title: input.title, description: input.description, questions: input.questions };
}

export function parseExtraction(text: string): RichAskInput | null {
	try {
		let json = text.trim();
		const fenced = json.match(/```(?:json)?\s*([\s\S]*?)```/);
		if (fenced) json = fenced[1].trim();
		return normalizeExtraction(JSON.parse(json) as unknown);
	} catch {
		return null;
	}
}

export function parseExtractionResponse(response: AssistantMessage): RichAskInput | null {
	for (const content of response.content) {
		if (content.type !== "toolCall" || content.name !== EXTRACTION_TOOL.name) continue;
		const parsed = normalizeExtraction(content.arguments);
		if (parsed) return parsed;
	}
	const responseText = response.content
		.filter((content): content is { type: "text"; text: string } => content.type === "text")
		.map((content) => content.text)
		.join("\n");
	return parseExtraction(responseText);
}

export function createBroadFallbackQuestion(source: string, reason: string): RichAskInput {
	return {
		title: "Answer assistant request",
		description: `Automatic detailed question extraction failed (${reason}). Instead of losing context, this fallback shows the full original assistant message and gives you one multiline answer box.`,
		questions: [
			{
				id: "answer_original_message",
				type: "text",
				label: "Answer",
				prompt: "Please answer the assistant's question(s) or request using the preserved original message below.",
				body: source,
				placeholder: `Type your full answer here. Multiline answers are supported with ${keyText("tui.input.newLine")}.`,
				required: false,
			},
		],
	};
}

function reasoningForModel(model: Model<Api>, level: ModelThinkingLevel): ThinkingLevel | undefined {
	const clamped = clampThinkingLevel(model, level);
	return clamped === "off" ? undefined : clamped;
}

function availableAttempt(
	ctx: ExtensionContext,
	model: Model<Api>,
	level: ModelThinkingLevel,
	source: ExtractionAttempt["source"],
): ExtractionAttempt | undefined {
	if (!ctx.modelRegistry.hasConfiguredAuth(model)) return undefined;
	return { model, thinking: reasoningForModel(model, level), source };
}

export async function completeExtractionAttempt(
	ctx: ExtensionContext,
	attempt: ExtractionAttempt,
	context: Context,
	options: { signal?: AbortSignal; reasoning?: ThinkingLevel; toolChoice?: "auto" | "none" },
): Promise<AssistantMessage> {
	return ctx.modelRegistry.complete(attempt.model, context, options);
}

export async function resolveExtractionAttempts(
	ctx: ExtensionContext,
	config: ExtractionConfig,
	sessionThinking: ModelThinkingLevel,
): Promise<ExtractionAttempts> {
	const attempts: ExtractionAttempt[] = [];
	let warning: string | undefined;
	let configuredUnavailable: string | undefined;

	if (config.mode === "custom") {
		const configured = ctx.modelRegistry.find(config.provider, config.model);
		const attempt = configured
			? availableAttempt(ctx, configured, config.thinkingLevel, "configured")
			: undefined;
		if (attempt) attempts.push(attempt);
		else configuredUnavailable = `Configured extraction model ${config.provider}/${config.model} is unavailable`;
	}

	const sessionModel = ctx.model;
	const sessionLevel = config.mode === "inherit" ? EXTRACTION_THINKING_LEVEL : sessionThinking;
	const duplicatesConfigured = sessionModel && attempts.some((attempt) =>
		attempt.model.provider === sessionModel.provider
		&& attempt.model.id === sessionModel.id
		&& attempt.thinking === reasoningForModel(sessionModel, sessionLevel),
	);

	if (config.mode === "custom" && !configuredUnavailable) {
		const fallback = sessionModel && !duplicatesConfigured
			? async () => availableAttempt(ctx, sessionModel, sessionLevel, "session")
			: undefined;
		return { attempts, warning, fallback };
	}

	if (sessionModel && !duplicatesConfigured) {
		const sessionAttempt = availableAttempt(ctx, sessionModel, sessionLevel, "session");
		if (sessionAttempt) attempts.push(sessionAttempt);
		else if (config.mode === "inherit") warning = `Session model ${sessionModel.provider}/${sessionModel.id} is not authenticated`;
	} else if (!sessionModel && config.mode === "inherit") {
		warning = "No session model is selected; using the broad fallback question";
	}

	if (configuredUnavailable) {
		warning = attempts.some((attempt) => attempt.source === "session")
			? `${configuredUnavailable}; falling back to session settings`
			: `${configuredUnavailable}, and no authenticated session model is available; using the broad fallback question`;
	}

	return { attempts, warning };
}

export async function runExtractionAttempts(
	ctx: ExtensionContext,
	resolution: ExtractionAttempts,
	source: string,
	options: ExtractionRunOptions = {},
): Promise<RichAskInput | null> {
	const attempts = resolution.attempts.slice();
	let fallback = resolution.fallback;
	const failures: string[] = [];
	const userMessage: UserMessage = {
		role: "user",
		content: [{ type: "text", text: source }],
		timestamp: Date.now(),
	};

	for (let index = 0; index < attempts.length; index++) {
		const attempt = attempts[index];
		try {
			const response = await completeExtractionAttempt(
				ctx,
				attempt,
				{ systemPrompt: EXTRACTION_SYSTEM_PROMPT, messages: [userMessage], tools: [EXTRACTION_TOOL] },
				{
					signal: options.signal,
					reasoning: attempt.thinking,
					toolChoice: "auto",
				},
			);
			if (response.stopReason === "aborted") return null;
			const parsed = parseExtractionResponse(response);
			if (parsed) return parsed;
			failures.push(`${attempt.model.provider}/${attempt.model.id} returned unusable structured output`);
		} catch (error) {
			if (options.signal?.aborted) return null;
			failures.push(`${attempt.model.provider}/${attempt.model.id}: ${(error as Error).message}`);
		}

		if (!attempts[index + 1] && fallback) {
			const resolveFallback = fallback;
			fallback = undefined;
			const fallbackAttempt = await resolveFallback();
			if (fallbackAttempt) attempts.push(fallbackAttempt);
		}
		const next = attempts[index + 1];
		if (next) options.onRetry?.(next);
	}

	options.onFailure?.();
	return createBroadFallbackQuestion(source, failures.join("; ") || "no extraction model succeeded");
}

export function resolveExtractionThinking(model: Model<Api>, preferred: ModelThinkingLevel = EXTRACTION_THINKING_LEVEL) {
	return reasoningForModel(model, preferred);
}

export function lastAssistantText(ctx: ExtensionContext): string | undefined {
	const branch = ctx.sessionManager.getBranch();
	for (let index = branch.length - 1; index >= 0; index--) {
		const entry = branch[index];
		if (entry.type !== "message") continue;
		const message = entry.message as { role?: string; stopReason?: string; content?: Array<{ type?: string; text?: string }> };
		if (message.role !== "assistant") continue;
		if (message.stopReason && message.stopReason !== "stop") continue;
		const parts = Array.isArray(message.content)
			? message.content.filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text as string)
			: [];
		if (parts.length) return parts.join("\n");
	}
	return undefined;
}
