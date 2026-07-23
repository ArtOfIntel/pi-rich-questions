import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ModelThinkingLevel } from "@earendil-works/pi-ai";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

export const EXTRACTION_CONFIG_VERSION = 1 as const;

export type ExtractionConfig =
	| { version: typeof EXTRACTION_CONFIG_VERSION; mode: "inherit" }
	| {
		version: typeof EXTRACTION_CONFIG_VERSION;
		mode: "custom";
		provider: string;
		model: string;
		thinkingLevel: ModelThinkingLevel;
	};

export function extractionConfigPath(): string {
	return join(getAgentDir(), "pi-rich-questions.json");
}

export function isExtractionConfig(value: unknown): value is ExtractionConfig {
	if (!value || typeof value !== "object") return false;
	const config = value as Record<string, unknown>;
	if (config.version !== EXTRACTION_CONFIG_VERSION) return false;
	if (config.mode === "inherit") return true;
	return config.mode === "custom"
		&& typeof config.provider === "string"
		&& config.provider.length > 0
		&& typeof config.model === "string"
		&& config.model.length > 0
		&& ["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(config.thinkingLevel as string);
}

export function loadExtractionConfig(path = extractionConfigPath()): ExtractionConfig | undefined {
	try {
		const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
		return isExtractionConfig(value) ? value : undefined;
	} catch {
		return undefined;
	}
}

export function saveExtractionConfig(config: ExtractionConfig, path = extractionConfigPath()): void {
	mkdirSync(dirname(path), { recursive: true });
	const temporaryPath = `${path}.${process.pid}.tmp`;
	writeFileSync(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
	renameSync(temporaryPath, path);
}

export function inheritExtractionConfig(): ExtractionConfig {
	return { version: EXTRACTION_CONFIG_VERSION, mode: "inherit" };
}
