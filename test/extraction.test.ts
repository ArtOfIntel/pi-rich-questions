import { describe, expect, test } from "bun:test";
import {
	completeExtractionAttempt,
	createBroadFallbackQuestion,
	parseExtraction,
	resolveExtractionAttempts,
	resolveExtractionThinking,
	runExtractionAttempts,
} from "../extensions/pi-rich-questions/extraction.js";

describe("extraction", () => {
	test("parses plain and fenced JSON", () => {
		expect(parseExtraction('{"questions":[]}')).toEqual({ questions: [] });
		expect(parseExtraction('```json\n{"title":"T","questions":[]}\n```')).toEqual({ title: "T", questions: [] });
		expect(parseExtraction("not json")).toBeNull();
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

	test("inherit uses the session model with low extraction thinking, clamped to model support", async () => {
		const session = {
			provider: "session",
			id: "main",
			reasoning: true,
			thinkingLevelMap: { minimal: "low", low: null, medium: null, high: null, xhigh: null, max: null },
		} as any;
		const result = await resolveExtractionAttempts({
			model: session,
			modelRegistry: {
				async getApiKeyAndHeaders() { return { ok: true, apiKey: "key" }; },
			},
		} as any, { version: 1, mode: "inherit" }, "high");

		expect(result.attempts).toHaveLength(1);
		expect(result.attempts[0].model).toBe(session);
		expect(result.attempts[0].thinking).toBe("minimal");
	});

	test("resolves custom credentials first and leaves session fallback auth lazy", async () => {
		const configured = { provider: "custom", id: "fast", reasoning: true } as any;
		const session = { provider: "session", id: "main", reasoning: true } as any;
		const authCalls: string[] = [];
		const result = await resolveExtractionAttempts({
			model: session,
			modelRegistry: {
				find(provider: string, id: string) {
					return provider === configured.provider && id === configured.id ? configured : undefined;
				},
				async getApiKeyAndHeaders(model: any) {
					authCalls.push(model.provider);
					return { ok: true, apiKey: `${model.provider}-key` };
				},
			},
		} as any, {
			version: 1,
			mode: "custom",
			provider: configured.provider,
			model: configured.id,
			thinkingLevel: "low",
		}, "medium");

		expect(result.warning).toBeUndefined();
		expect(result.attempts.map((attempt) => attempt.source)).toEqual(["configured"]);
		expect(result.attempts[0].thinking).toBe("low");
		expect(authCalls).toEqual(["custom"]);

		const fallback = await result.fallback?.();
		expect(fallback?.source).toBe("session");
		expect(fallback?.thinking).toBe("medium");
		expect(authCalls).toEqual(["custom", "session"]);
	});

	test("retries configured extraction failure with lazy session auth through registered provider handlers", async () => {
		const configured = { provider: "custom", id: "fast", reasoning: true } as any;
		const session = { provider: "session", id: "main", reasoning: true } as any;
		const authCalls: string[] = [];
		const streamCalls: string[] = [];
		const retries: string[] = [];
		const ctx = {
			model: session,
			modelRegistry: {
				find() { return configured; },
				async getApiKeyAndHeaders(model: any) {
					authCalls.push(model.provider);
					return { ok: true, apiKey: `${model.provider}-key` };
				},
				getRegisteredProviderConfig(provider: string) {
					return {
						streamSimple(_model: any, _context: any, options: any) {
							streamCalls.push(`${provider}:${options.apiKey}:${options.reasoning}`);
							return {
								result: async () => {
									if (provider === "custom") throw new Error("configured failed");
									return {
										role: "assistant",
										content: [{ type: "text", text: '{"questions":[{"id":"q","type":"text","prompt":"Q"}]}' }],
										stopReason: "stop",
									};
								},
							};
						},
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

		expect(authCalls).toEqual(["custom"]);
		const result = await runExtractionAttempts(ctx, resolution, "source", {
			onRetry: (attempt) => retries.push(attempt.source),
		});

		expect(result?.questions[0].prompt).toBe("Q");
		expect(authCalls).toEqual(["custom", "session"]);
		expect(streamCalls).toEqual(["custom:custom-key:low", "session:session-key:high"]);
		expect(retries).toEqual(["session"]);
	});

	test("successful custom extraction never resolves session fallback credentials", async () => {
		const configured = { provider: "custom", id: "fast", reasoning: true } as any;
		const session = { provider: "session", id: "main", reasoning: true } as any;
		const authCalls: string[] = [];
		const ctx = {
			model: session,
			modelRegistry: {
				find() { return configured; },
				async getApiKeyAndHeaders(model: any) {
					authCalls.push(model.provider);
					return { ok: true, apiKey: "key" };
				},
				getRegisteredProviderConfig() {
					return {
						streamSimple() {
							return { result: async () => ({ role: "assistant", content: [{ type: "text", text: '{"questions":[]}' }], stopReason: "stop" }) };
						},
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
		}, "medium");
		await runExtractionAttempts(ctx, resolution, "source");
		expect(authCalls).toEqual(["custom"]);
	});

	test("dispatches extension-registered custom models through their runtime handler", async () => {
		const expected = { role: "assistant", content: [{ type: "text", text: "{}" }], stopReason: "stop" } as any;
		let receivedOptions: any;
		const attempt = {
			model: { provider: "custom-provider", id: "custom-model" } as any,
			auth: { ok: true as const, apiKey: "key" },
			thinking: "low" as const,
			source: "configured" as const,
		};
		const result = await completeExtractionAttempt({
			modelRegistry: {
				getRegisteredProviderConfig() {
					return {
						streamSimple(_model: any, _context: any, options: any) {
							receivedOptions = options;
							return { result: async () => expected };
						},
					};
				},
			},
		} as any, attempt, { messages: [] }, { apiKey: "key", reasoning: "low" });

		expect(result).toBe(expected);
		expect(receivedOptions).toEqual({ apiKey: "key", reasoning: "low" });
	});

	test("falls back to session settings when saved model resolution fails", async () => {
		const session = { provider: "session", id: "main", reasoning: false } as any;
		const result = await resolveExtractionAttempts({
			model: session,
			modelRegistry: {
				find() { return undefined; },
				async getApiKeyAndHeaders() { return { ok: true, apiKey: "key" }; },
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
		expect(result.attempts[0].source).toBe("session");
		expect(result.attempts[0].thinking).toBeUndefined();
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
});
