import { describe, expect, test } from "bun:test";
import { createBroadFallbackQuestion, parseExtraction, resolveExtractionThinking } from "../extensions/pi-rich-questions/extraction.js";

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
		expect(resolveExtractionThinking({ reasoning: false })).toBeUndefined();
		expect(resolveExtractionThinking({ reasoning: true })).toBe("low");
		expect(resolveExtractionThinking({ reasoning: true, thinkingLevelMap: { minimal: "low" } })).toBe("minimal");
	});
});
