import type { Theme } from "@earendil-works/pi-coding-agent";
import { Markdown, type MarkdownTheme } from "@earendil-works/pi-tui";
import { widthSafe } from "./layout.js";

export function createMarkdownTheme(theme: Theme): MarkdownTheme {
	return {
		heading: (text) => theme.fg("mdHeading", text),
		link: (text) => theme.fg("mdLink", text),
		linkUrl: (text) => theme.fg("mdLinkUrl", text),
		code: (text) => theme.fg("mdCode", text),
		codeBlock: (text) => theme.fg("mdCodeBlock", text),
		codeBlockBorder: (text) => theme.fg("mdCodeBlockBorder", text),
		quote: (text) => theme.fg("mdQuote", text),
		quoteBorder: (text) => theme.fg("mdQuoteBorder", text),
		hr: (text) => theme.fg("mdHr", text),
		listBullet: (text) => theme.fg("mdListBullet", text),
		bold: (text) => theme.bold(text),
		italic: (text) => theme.italic(text),
		strikethrough: (text) => theme.strikethrough(text),
		underline: (text) => theme.underline(text),
	};
}

export function renderMarkdown(
	text: string | undefined,
	width: number,
	theme: Theme,
	color: (value: string) => string = (value) => theme.fg("text", value),
): string[] {
	if (!text || !text.trim()) return [];
	const safeWidth = Math.max(1, Math.floor(width));
	const markdown = new Markdown(text, 0, 0, createMarkdownTheme(theme), { color });
	return markdown.render(safeWidth).map((line) => widthSafe(line, safeWidth));
}
