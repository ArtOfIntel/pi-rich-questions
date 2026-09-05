import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { applyViewport, assertLinesWithinWidth, ensureRangeVisible, wrapText } from "../extensions/pi-rich-questions/layout.js";

describe("layout", () => {
	test("wraps ANSI, CJK, emoji, combining characters, and long tokens safely", () => {
		const samples = [
			"\u001b[31mcolored text with a long sentence\u001b[0m",
			"選択肢の説明がとても長いです",
			"👩🏽‍💻 emoji and e\u0301 combining",
			"averyveryveryveryverylongunbrokentoken",
			"◉ selected ☑ checked",
		];
		for (const sample of samples) {
			const lines = wrapText(sample, 10, { prefix: "→ " });
			expect(lines.length).toBeGreaterThan(0);
			expect(assertLinesWithinWidth(lines, 10)).toBe(true);
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(10);
		}
	});

	test("keeps active range visible and supports manual viewport scrolling", () => {
		const lines = Array.from({ length: 30 }, (_, index) => `line ${index}`);
		expect(ensureRangeVisible(0, 5, 20, 20, lines.length)).toBe(16);
		const followed = applyViewport({ lines, width: 20, height: 6, scrollTop: 0, activeStart: 20, activeEnd: 20, followActive: true });
		expect(followed.scrollTop).toBe(16);
		expect(followed.lines).toHaveLength(6);
		expect(followed.lines.at(-1)).toContain("pageUp/pageDown");
		const manual = applyViewport({ lines, width: 20, height: 6, scrollTop: 3, activeStart: 20, activeEnd: 20, followActive: false });
		expect(manual.scrollTop).toBe(3);
	});

	test("adapts to tiny heights without exceeding dimensions", () => {
		const result = applyViewport({ lines: ["one", "two", "three"], width: 3, height: 1, scrollTop: 0, activeStart: 0, activeEnd: 0, followActive: true });
		expect(result.lines).toHaveLength(1);
		expect(result.lines.every((line) => visibleWidth(line) <= 3)).toBe(true);
	});
});
