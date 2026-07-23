import {
	clampThinkingLevel,
	type Api,
	type AssistantMessage,
	type Context,
	type Model,
	type ModelThinkingLevel,
	type SimpleStreamOptions,
	type ThinkingLevel,
	type UserMessage,
} from "@earendil-works/pi-ai";
import { completeSimple } from "@earendil-works/pi-ai/compat";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Check } from "typebox/value";
import type { ExtractionConfig } from "./extraction-config.js";
import { RichAskParams } from "./schema.js";
import type { RichAskInput } from "./types.js";

export const EXTRACTION_THINKING_LEVEL = "low" as const;

export interface ExtractionAttempt {
	model: Model<Api>;
	auth: {
		ok: true;
		apiKey?: string;
		headers?: Record<string, string>;
		env?: Record<string, string>;
	};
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

export function parseExtraction(text: string): RichAskInput | null {
	try {
		let json = text.trim();
		const fenced = json.match(/```(?:json)?\s*([\s\S]*?)```/);
		if (fenced) json = fenced[1].trim();
		const parsed = JSON.parse(json) as unknown;
		if (!Check(RichAskParams, parsed)) return null;
		const input = parsed as RichAskInput;
		return { title: input.title, description: input.description, questions: input.questions };
	} catch {
		return null;
	}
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
				placeholder: "Type your full answer here. Multiline answers are supported with Shift+Enter.",
				required: false,
			},
		],
	};
}

function reasoningForModel(model: Model<Api>, level: ModelThinkingLevel): ThinkingLevel | undefined {
	const clamped = clampThinkingLevel(model, level);
	return clamped === "off" ? undefined : clamped;
}

async function authenticatedAttempt(
	ctx: ExtensionContext,
	model: Model<Api>,
	level: ModelThinkingLevel,
	source: ExtractionAttempt["source"],
): Promise<ExtractionAttempt | undefined> {
	const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
	if (!auth.ok) return undefined;
	return { model, auth, thinking: reasoningForModel(model, level), source };
}

export async function completeExtractionAttempt(
	ctx: ExtensionContext,
	attempt: ExtractionAttempt,
	context: Context,
	options: SimpleStreamOptions,
): Promise<AssistantMessage> {
	const registered = ctx.modelRegistry.getRegisteredProviderConfig(attempt.model.provider);
	if (registered?.streamSimple) return registered.streamSimple(attempt.model, context, options).result();
	return completeSimple(attempt.model, context, options);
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
			? await authenticatedAttempt(ctx, configured, config.thinkingLevel, "configured")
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
			? () => authenticatedAttempt(ctx, sessionModel, sessionLevel, "session")
			: undefined;
		return { attempts, warning, fallback };
	}

	if (sessionModel && !duplicatesConfigured) {
		const sessionAttempt = await authenticatedAttempt(ctx, sessionModel, sessionLevel, "session");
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
				{ systemPrompt: EXTRACTION_SYSTEM_PROMPT, messages: [userMessage] },
				{
					apiKey: attempt.auth.apiKey,
					headers: attempt.auth.headers,
					env: attempt.auth.env,
					signal: options.signal,
					reasoning: attempt.thinking,
				},
			);
			if (response.stopReason === "aborted") return null;
			const responseText = response.content
				.filter((content): content is { type: "text"; text: string } => content.type === "text")
				.map((content) => content.text)
				.join("\n");
			const parsed = parseExtraction(responseText);
			if (parsed) return parsed;
			failures.push(`${attempt.model.provider}/${attempt.model.id} returned unusable JSON`);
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
