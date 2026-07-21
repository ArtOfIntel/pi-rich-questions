import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Check } from "typebox/value";
import { RichAskParams } from "./schema.js";
import type { RichAskInput } from "./types.js";

export const EXTRACTION_MODEL_PREFERENCES = [
	{ provider: "openai-codex", id: "gpt-5.4-mini" },
	{ provider: "openai", id: "gpt-5.4-mini" },
	{ provider: "github-copilot", id: "gpt-5.4-mini" },
	{ provider: "openrouter", id: "openai/gpt-5.4-mini" },
];
export const EXTRACTION_THINKING_LEVEL = "low" as const;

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

export async function selectExtractionModel(ctx: ExtensionContext) {
	for (const preference of EXTRACTION_MODEL_PREFERENCES) {
		const model = ctx.modelRegistry.find(preference.provider, preference.id);
		if (!model) continue;
		const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
		if (auth.ok) return { model, auth };
	}
	return null;
}

export function resolveExtractionThinking(model: { reasoning?: boolean; thinkingLevelMap?: Record<string, string | null | undefined> }) {
	if (!model.reasoning) return undefined;
	const map = model.thinkingLevelMap;
	if (!map) return EXTRACTION_THINKING_LEVEL;
	if (map.low !== undefined && map.low !== null) return "low" as const;
	if (map.minimal === "low") return "minimal" as const;
	return undefined;
}

export function lastAssistantText(ctx: ExtensionContext): string | undefined {
	const branch = ctx.sessionManager.getBranch();
	for (let index = branch.length - 1; index >= 0; index--) {
		const entry = branch[index];
		if (entry.type !== "message") continue;
		const message = entry.message as { role?: string; stopReason?: string; content?: Array<{ type?: string; text?: string }> };
		if (message.role !== "assistant") continue;
		if (message.stopReason && message.stopReason !== "stop") {
			ctx.ui.notify(`Last assistant message incomplete (${message.stopReason})`, "error");
			return undefined;
		}
		const parts = Array.isArray(message.content)
			? message.content.filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text as string)
			: [];
		if (parts.length) return parts.join("\n");
	}
	return undefined;
}
