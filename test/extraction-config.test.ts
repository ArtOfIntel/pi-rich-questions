import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { filterExtractionModels } from "../extensions/pi-rich-questions/config-ui.js";
import {
	inheritExtractionConfig,
	isExtractionConfig,
	loadExtractionConfig,
	saveExtractionConfig,
} from "../extensions/pi-rich-questions/extraction-config.js";

const temporaryDirectories: string[] = [];

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("extraction config", () => {
	test("persists inherit and custom global preferences", () => {
		const directory = mkdtempSync(join(tmpdir(), "pi-rich-questions-"));
		temporaryDirectories.push(directory);
		const path = join(directory, "config.json");

		saveExtractionConfig(inheritExtractionConfig(), path);
		expect(loadExtractionConfig(path)).toEqual({ version: 1, mode: "inherit" });

		const custom = {
			version: 1 as const,
			mode: "custom" as const,
			provider: "provider",
			model: "model",
			thinkingLevel: "low" as const,
		};
		saveExtractionConfig(custom, path);
		expect(loadExtractionConfig(path)).toEqual(custom);
	});

	test("rejects missing, malformed, and unsupported configuration", () => {
		expect(loadExtractionConfig("/path/that/does/not/exist")).toBeUndefined();
		expect(isExtractionConfig({ version: 2, mode: "inherit" })).toBe(false);
		expect(isExtractionConfig({ version: 1, mode: "custom", provider: "p", model: "m", thinkingLevel: "turbo" })).toBe(false);
	});

	test("searches available models by provider, ID, name, and multiple terms", () => {
		const models = [
			{ provider: "openai", id: "gpt-fast", name: "Fast GPT" },
			{ provider: "anthropic", id: "claude-large", name: "Claude Large" },
		] as any[];
		expect(filterExtractionModels(models, "anthropic")).toEqual([models[1]]);
		expect(filterExtractionModels(models, "gpt fast")).toEqual([models[0]]);
		expect(filterExtractionModels(models, "large claude")).toEqual([models[1]]);
	});
});
