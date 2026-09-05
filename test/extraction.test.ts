import { describe, expect, test } from "bun:test";
import {
	createFauxCore,
	createProvider,
	fauxAssistantMessage,
	fauxToolCall,
	InMemoryCredentialStore,
} from "@earendil-works/pi-ai";
import { ModelRegistry, ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
	completeExtractionAttempt,
	createBroadFallbackQuestion,
	EXTRACTION_TOOL,
	parseExtraction,
	parseExtractionResponse,
	resolveExtractionAttempts,
	resolveExtractionThinking,
	runExtractionAttempts,
} from "../extensions/pi-rich-questions/extraction.js";

function textResponse(text: string, stopReason = "stop") {
	return { role: "assistant", content: [{ type: "text", text }], stopReason } as any;
}

describe("extraction", () => {
	test("parses plain and fenced JSON", () => {
		expect(parseExtraction('{"questions":[]}')).toEqual({ questions: [] });
		expect(parseExtraction('```json\n{"title":"T","questions":[]}\n```')).toEqual({ title: "T", questions: [] });
		expect(parseExtraction("not json")).toBeNull();
	});

	test("prefers validated submit_questions arguments and falls back to text JSON", () => {
		const structured = parseExtractionResponse({
			content: [{
				type: "toolCall",
				name: "submit_questions",
				arguments: { title: "Structured", questions: [{ id: "q", type: "text", prompt: "Q" }] },
			}],
		} as any);
		expect(structured?.title).toBe("Structured");

		const fallback = parseExtractionResponse({
			content: [
				{ type: "toolCall", name: "submit_questions", arguments: { questions: [null] } },
				{ type: "text", text: '{"questions":[]}' },
			],
		} as any);
		expect(fallback).toEqual({ questions: [] });
	});

	test("rejects structurally malformed extracted questions and options", () => {
		for (const malformed of [
			'{"questions":[null]}',
			'{"questions":[{"id":"q","type":"bogus","prompt":"Q"}]}',
			'{"questions":[{"id":"q","type":"radio","prompt":"Q","options":[null]}]}',
			'{"questions":[{"id":"q","type":"radio","prompt":"Q","options":[{"label":3}]}]}',
			'{"questions":[{"id":"q","type":"text"}]}',
		]) expect(parseExtraction(malformed)).toBeNull();
	});

	test("fallback preserves the complete source message", () => {
		const fallback = createBroadFallbackQuestion("full original", "failure");
		expect(fallback.questions).toHaveLength(1);
		expect(fallback.questions[0].body).toBe("full original");
		expect(fallback.questions[0].required).toBe(false);
	});

	test("resolves provider-compatible extraction reasoning", () => {
		expect(resolveExtractionThinking({ reasoning: false } as any)).toBeUndefined();
		expect(resolveExtractionThinking({ reasoning: true } as any)).toBe("low");
		expect(resolveExtractionThinking({
			reasoning: true,
			thinkingLevelMap: { minimal: "low", low: null, medium: null, high: null, xhigh: null, max: null },
		} as any)).toBe("minimal");
	});

	test("inherit uses the authenticated session model with low extraction thinking", async () => {
		const session = {
			provider: "session",
			id: "main",
			reasoning: true,
			thinkingLevelMap: { minimal: "low", low: null, medium: null, high: null, xhigh: null, max: null },
		} as any;
		const result = await resolveExtractionAttempts({
			model: session,
			modelRegistry: { hasConfiguredAuth() { return true; } },
		} as any, { version: 1, mode: "inherit" }, "high");

		expect(result.attempts).toHaveLength(1);
		expect(result.attempts[0]).toMatchObject({ model: session, thinking: "minimal", source: "session" });
		expect(result.attempts[0]).not.toHaveProperty("auth");
	});

	test("checks the custom model first and leaves session fallback availability lazy", async () => {
		const configured = { provider: "custom", id: "fast", reasoning: true } as any;
		const session = { provider: "session", id: "main", reasoning: true } as any;
		const availabilityCalls: string[] = [];
		const result = await resolveExtractionAttempts({
			model: session,
			modelRegistry: {
				find() { return configured; },
				hasConfiguredAuth(model: any) {
					availabilityCalls.push(model.provider);
					return true;
				},
			},
		} as any, { version: 1, mode: "custom", provider: "custom", model: "fast", thinkingLevel: "low" }, "medium");

		expect(result.attempts.map((attempt) => attempt.source)).toEqual(["configured"]);
		expect(availabilityCalls).toEqual(["custom"]);
		expect(await result.fallback?.()).toMatchObject({ source: "session", thinking: "medium" });
		expect(availabilityCalls).toEqual(["custom", "session"]);
	});

	test("retries through ModelRegistry.complete and accepts structured arguments", async () => {
		const configured = { provider: "custom", id: "fast", reasoning: true } as any;
		const session = { provider: "session", id: "main", reasoning: true } as any;
		const availabilityCalls: string[] = [];
		const completeCalls: any[] = [];
		const retries: string[] = [];
		const ctx = {
			model: session,
			modelRegistry: {
				find() { return configured; },
				hasConfiguredAuth(model: any) { availabilityCalls.push(model.provider); return true; },
				async complete(model: any, context: any, options: any) {
					completeCalls.push({ model, context, options });
					if (model.provider === "custom") throw new Error("configured failed");
					return {
						role: "assistant",
						content: [{
							type: "toolCall",
							name: "submit_questions",
							arguments: { questions: [{ id: "q", type: "text", prompt: "Q" }] },
						}],
						stopReason: "toolUse",
					};
				},
			},
		} as any;
		const resolution = await resolveExtractionAttempts(ctx, {
			version: 1,
			mode: "custom",
			provider: "custom",
			model: "fast",
			thinkingLevel: "low",
		}, "high");

		const result = await runExtractionAttempts(ctx, resolution, "source", {
			onRetry: (attempt) => retries.push(attempt.source),
		});

		expect(result?.questions[0].prompt).toBe("Q");
		expect(availabilityCalls).toEqual(["custom", "session"]);
		expect(retries).toEqual(["session"]);
		expect(completeCalls.map((call) => `${call.model.provider}:${call.options.reasoning}`)).toEqual(["custom:low", "session:high"]);
		expect(completeCalls[0].options).toEqual({ signal: undefined, reasoning: "low", toolChoice: "auto" });
		expect(completeCalls[0].context.tools).toEqual([EXTRACTION_TOOL]);
		expect(completeCalls[0].context.tools[0].constrainedSampling).toEqual({ type: "json_schema", strict: "prefer" });
	});

	test("successful custom extraction never checks the session fallback", async () => {
		const configured = { provider: "custom", id: "fast", reasoning: true } as any;
		const session = { provider: "session", id: "main", reasoning: true } as any;
		const availabilityCalls: string[] = [];
		const ctx = {
			model: session,
			modelRegistry: {
				find() { return configured; },
				hasConfiguredAuth(model: any) { availabilityCalls.push(model.provider); return true; },
				async complete() { return textResponse('{"questions":[]}'); },
			},
		} as any;
		const resolution = await resolveExtractionAttempts(ctx, {
			version: 1,
			mode: "custom",
			provider: "custom",
			model: "fast",
			thinkingLevel: "low",
		}, "medium");
		await runExtractionAttempts(ctx, resolution, "source");
		expect(availabilityCalls).toEqual(["custom"]);
	});

	test("dispatches extension-registered models through the provider-aware runtime", async () => {
		const expected = textResponse("{}");
		let received: any;
		const attempt = {
			model: { provider: "native-extension-provider", id: "custom-model" } as any,
			thinking: "low" as const,
			source: "configured" as const,
		};
		const result = await completeExtractionAttempt({
			modelRegistry: {
				async complete(model: any, context: any, options: any) {
					received = { model, context, options };
					return expected;
				},
			},
		} as any, attempt, { messages: [] }, { reasoning: "low", toolChoice: "auto" });

		expect(result).toBe(expected);
		expect(received.model).toBe(attempt.model);
		expect(received.options).toEqual({ reasoning: "low", toolChoice: "auto" });
	});

	test("preserves credential-resolved endpoints, header deletion markers, and provider environment", async () => {
		const core = createFauxCore({ provider: "native-extraction", api: "native-extraction-api" });
		let dispatched: any;
		const provider = createProvider({
			id: "native-extraction",
			name: "Native extraction test",
			baseUrl: "https://provider.invalid",
			headers: { "x-provider": "base", "x-remove": "provider-default" },
			auth: {
				apiKey: {
					name: "Native test auth",
					async resolve() {
						return {
							auth: {
								apiKey: "resolved-key",
								baseUrl: "https://credential.invalid",
								headers: { "x-auth": "credential", "x-remove": null },
							},
							env: { NATIVE_TENANT: "tenant-a" },
						};
					},
				},
			},
			models: core.models,
			api: {
				stream(model, context, options) {
					dispatched = { model, context, options };
					return core.stream(model, context, options);
				},
				streamSimple: core.streamSimple,
			},
		});
		core.setResponses([fauxAssistantMessage(
			fauxToolCall("submit_questions", { questions: [{ id: "q", type: "text", prompt: "Q" }] }),
			{ stopReason: "toolUse" },
		)]);
		const runtime = await ModelRuntime.create({
			credentials: new InMemoryCredentialStore(),
			modelsPath: null,
			refreshOnCreate: false,
		});
		const registry = new ModelRegistry(runtime);
		registry.registerProvider(provider);

		const result = await runExtractionAttempts({ modelRegistry: registry } as any, {
			attempts: [{ model: core.getModel(), thinking: "low", source: "configured" }],
		}, "source");

		expect(result?.questions[0].prompt).toBe("Q");
		expect(dispatched.model.baseUrl).toBe("https://credential.invalid");
		expect(dispatched.options.apiKey).toBe("resolved-key");
		expect(dispatched.options.headers).toEqual({ "x-auth": "credential", "x-remove": null });
		expect(dispatched.options.env).toEqual({ NATIVE_TENANT: "tenant-a" });
		expect(dispatched.context.tools[0]).toEqual(EXTRACTION_TOOL);
	});

	test("falls back to session settings when saved model resolution fails", async () => {
		const session = { provider: "session", id: "main", reasoning: false } as any;
		const result = await resolveExtractionAttempts({
			model: session,
			modelRegistry: {
				find() { return undefined; },
				hasConfiguredAuth() { return true; },
			},
		} as any, {
			version: 1,
			mode: "custom",
			provider: "missing",
			model: "missing",
			thinkingLevel: "low",
		}, "high");

		expect(result.warning).toContain("falling back to session settings");
		expect(result.attempts).toHaveLength(1);
		expect(result.attempts[0]).toMatchObject({ source: "session", thinking: undefined });
	});

	test("explains when no session fallback is available", async () => {
		const inherit = await resolveExtractionAttempts({
			model: undefined,
			modelRegistry: {},
		} as any, { version: 1, mode: "inherit" }, "low");
		expect(inherit.attempts).toEqual([]);
		expect(inherit.warning).toContain("No session model");

		const custom = await resolveExtractionAttempts({
			model: undefined,
			modelRegistry: { find() { return undefined; } },
		} as any, { version: 1, mode: "custom", provider: "missing", model: "missing", thinkingLevel: "low" }, "low");
		expect(custom.attempts).toEqual([]);
		expect(custom.warning).toContain("no authenticated session model");
		expect(custom.warning).toContain("broad fallback");
	});

	test("treats an aborted response or signal as cancellation", async () => {
		const attempt = { model: { provider: "p", id: "m" }, source: "session" } as any;
		const aborted = await runExtractionAttempts({
			modelRegistry: { async complete() { return textResponse("", "aborted"); } },
		} as any, { attempts: [attempt] }, "source");
		expect(aborted).toBeNull();

		const controller = new AbortController();
		controller.abort();
		const cancelled = await runExtractionAttempts({
			modelRegistry: { async complete() { throw new Error("aborted"); } },
		} as any, { attempts: [attempt] }, "source", { signal: controller.signal });
		expect(cancelled).toBeNull();
	});
});
