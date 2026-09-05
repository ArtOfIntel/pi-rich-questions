import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { keyText } from "@earendil-works/pi-coding-agent";

export interface WrappedTextOptions {
	prefix?: string;
	continuationPrefix?: string;
	formatLine?: (line: string) => string;
}

export function widthSafe(line: string, width: number): string {
	return truncateToWidth(line, Math.max(1, Math.floor(width)), "");
}

export function wrapText(text: string | undefined, width: number, options: WrappedTextOptions = {}): string[] {
	if (!text || !text.trim()) return [];
	const safeWidth = Math.max(1, Math.floor(width));
	const prefix = options.prefix ?? "";
	const continuationPrefix = options.continuationPrefix ?? " ".repeat(visibleWidth(prefix));
	const output: string[] = [];
	const sourceLines = String(text).replace(/\r\n?/g, "\n").split("\n");

	for (const [sourceIndex, sourceLine] of sourceLines.entries()) {
		const currentPrefix = sourceIndex === 0 ? prefix : continuationPrefix;
		const available = Math.max(1, safeWidth - visibleWidth(currentPrefix));
		const styled = options.formatLine ? options.formatLine(sourceLine) : sourceLine;
		const wrapped = wrapTextWithAnsi(styled, available);
		const pieces = wrapped.length ? wrapped : [""];
		for (const [pieceIndex, piece] of pieces.entries()) {
			const linePrefix = sourceIndex === 0 && pieceIndex === 0 ? prefix : continuationPrefix;
			output.push(widthSafe(`${linePrefix}${piece}`, safeWidth));
		}
	}
	return output;
}

export function assertLinesWithinWidth(lines: string[], width: number): boolean {
	return lines.every((line) => visibleWidth(line) <= Math.max(1, width));
}

export function clampScrollTop(scrollTop: number, lineCount: number, contentRows: number): number {
	return Math.max(0, Math.min(Math.max(0, lineCount - contentRows), Math.floor(scrollTop)));
}

export function ensureRangeVisible(
	scrollTop: number,
	contentRows: number,
	activeStart: number,
	activeEnd: number,
	lineCount: number,
): number {
	let next = clampScrollTop(scrollTop, lineCount, contentRows);
	if (activeStart < next) next = activeStart;
	if (activeEnd >= next + contentRows) next = activeEnd - contentRows + 1;
	return clampScrollTop(next, lineCount, contentRows);
}

export interface ViewportInput {
	lines: string[];
	width: number;
	height: number;
	scrollTop: number;
	activeStart: number;
	activeEnd: number;
	followActive: boolean;
}

export interface ViewportResult {
	lines: string[];
	scrollTop: number;
	contentRows: number;
	overflow: boolean;
}

export function applyViewport(input: ViewportInput): ViewportResult {
	const width = Math.max(1, Math.floor(input.width));
	const height = Math.max(1, Math.floor(input.height));
	const safeLines = input.lines.map((line) => widthSafe(line, width));
	if (safeLines.length <= height) {
		return { lines: safeLines, scrollTop: 0, contentRows: height, overflow: false };
	}

	if (height === 1) {
		const scrollTop = input.followActive
			? clampScrollTop(input.activeStart, safeLines.length, 1)
			: clampScrollTop(input.scrollTop, safeLines.length, 1);
		return { lines: safeLines.slice(scrollTop, scrollTop + 1), scrollTop, contentRows: 1, overflow: true };
	}

	const contentRows = height - 1;
	let scrollTop = clampScrollTop(input.scrollTop, safeLines.length, contentRows);
	if (input.followActive) {
		scrollTop = ensureRangeVisible(scrollTop, contentRows, input.activeStart, input.activeEnd, safeLines.length);
	}
	const visible = safeLines.slice(scrollTop, scrollTop + contentRows);
	const above = scrollTop;
	const below = Math.max(0, safeLines.length - (scrollTop + contentRows));
	const status = ` ${keyText("tui.select.pageUp")}/${keyText("tui.select.pageDown")} • ${above > 0 ? `↑${above}` : ""}${above > 0 && below > 0 ? " • " : ""}${below > 0 ? `↓${below}` : ""}`;
	visible.push(widthSafe(status, width));
	return { lines: visible, scrollTop, contentRows, overflow: true };
}
