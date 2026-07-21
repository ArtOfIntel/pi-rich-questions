import { describe, expect, test } from "bun:test";
import { CURSOR_MARKER } from "@earendil-works/pi-tui";
import richQuestions from "../extensions/pi-rich-questions/index.js";
import { runRichForm } from "../extensions/pi-rich-questions/form.js";

function registrations() {
	const tools: any[] = [];
	const commands = new Map<string, any>();
	richQuestions({
		registerTool(tool: any) { tools.push(tool); },
		registerCommand(name: string, command: any) { commands.set(name, command); },
	} as any);
	return { tools, commands };
}

const theme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	italic: (text: string) => text,
	strikethrough: (text: string) => text,
	underline: (text: string) => text,
} as any;

function driveForm(
	input: any,
	rows: number,
	drive: (component: any) => void,
) {
	return runRichForm({
		mode: "tui",
		ui: {
			custom(factory: any) {
				return new Promise((resolve, reject) => {
					const tui = { terminal: { rows, columns: 40 }, requestRender() {} };
					Promise.resolve(factory(tui, theme, {}, resolve)).then((component: any) => {
						try {
							component.render(40);
							drive(component);
						} catch (error) {
							reject(error);
						}
					}, reject);
				});
			},
		},
	} as any, input);
}

describe("extension integration", () => {
	test("registers the stable public tool and command names", () => {
		const { tools, commands } = registrations();
		expect(tools.map((tool) => tool.name)).toEqual(["ask_rich_questions"]);
		expect(commands.has("answer-rich")).toBe(true);
	});

	test("tool rejects RPC before invoking custom UI", async () => {
		const { tools } = registrations();
		let customCalled = false;
		const result = await tools[0].execute("id", { questions: [{ id: "q", type: "text", prompt: "Q" }] }, undefined, undefined, {
			mode: "rpc",
			ui: { custom() { customCalled = true; } },
		});
		expect(customCalled).toBe(false);
		expect(result.content[0].text).toContain("requires Pi TUI mode");
	});

	test("answer-rich rejects RPC before inspecting session or extraction models", async () => {
		const { commands } = registrations();
		const notifications: string[] = [];
		await commands.get("answer-rich").handler("", {
			mode: "rpc",
			ui: { notify(message: string) { notifications.push(message); } },
			get sessionManager() { throw new Error("must not inspect session"); },
			get modelRegistry() { throw new Error("must not inspect models"); },
		});
		expect(notifications[0]).toContain("requires Pi TUI mode");
	});

	test("supports option-note editing and successful submission", async () => {
		const result = await runRichForm({
			mode: "tui",
			ui: {
				custom(factory: any) {
					return new Promise((resolve, reject) => {
						const tui = { terminal: { rows: 12, columns: 40 }, requestRender() {} };
						Promise.resolve(factory(tui, theme, {}, resolve)).then((component: any) => {
							try {
								component.render(40);
								component.handleInput("n");
								for (const character of "reason") component.handleInput(character);
								component.handleInput("\r");
								component.handleInput("\r");
								component.handleInput("\r");
							} catch (error) { reject(error); }
						}, reject);
					});
				},
			},
		} as any, {
			questions: [{ id: "q", type: "radio", prompt: "Q", options: [{ label: "A", value: "a" }] }],
		});
		expect(result.cancelled).toBe(false);
		expect(result.answers[0].value).toBe("a");
		expect(result.answers[0].optionNotes?.[0].note).toBe("reason");
	});

	test("Ctrl-C always cancels and Esc exits editing before cancelling", async () => {
		for (const sequence of [["\x03"], ["n", "x", "\x1b", "\x1b"]]) {
			const result = await driveForm(
				{ questions: [{ id: "q", type: "radio", prompt: "Q", options: [{ label: "A" }] }] },
				16,
				(component) => { for (const key of sequence) component.handleInput(key); },
			);
			expect(result.cancelled).toBe(true);
		}
	});

	test("never renders more component rows than tiny terminals provide", async () => {
		for (const rows of [1, 2, 3]) {
			let rendered: string[] = [];
			const result = await driveForm(
				{ questions: [{ id: "q", type: "radio", prompt: "A long prompt ".repeat(20), options: [{ label: "A" }] }] },
				rows,
				(component) => {
					rendered = component.render(40);
					expect(rendered.length).toBeLessThanOrEqual(rows);
					component.handleInput("\x03");
				},
			);
			expect(result.cancelled).toBe(true);
		}
	});

	test("keeps the focused multiline editor cursor marker visible in a small viewport", async () => {
		let rendered: string[] = [];
		await driveForm(
			{ questions: [{ id: "q", type: "text", prompt: "Context ".repeat(30) }] },
			5,
			(component) => {
				component.focused = true;
				for (const character of "first") component.handleInput(character);
				component.handleInput("\n");
				for (const character of "second line") component.handleInput(character);
				rendered = component.render(40);
				expect(rendered.join("\n")).toContain(CURSOR_MARKER);
				component.handleInput("\x03");
			},
		);
	});

	test("delegates raw LF, Shift+Enter, and backslash+Enter newline behavior to Editor", async () => {
		for (const [newlineKey, expected] of [
			["\n", "first\nsecond"],
			["\x1b[13;2u", "first\nsecond"],
			["\\\r", "first\nsecond"],
		] as const) {
			const result = await driveForm(
				{ questions: [{ id: "q", type: "text", prompt: "Q" }] },
				16,
				(component) => {
					for (const character of "first") component.handleInput(character);
					if (newlineKey === "\\\r") {
						component.handleInput("\\");
						component.handleInput("\r");
					} else component.handleInput(newlineKey);
					for (const character of "second") component.handleInput(character);
					component.handleInput("\r");
					component.handleInput("\r");
				},
			);
			expect(result.answers[0].value).toBe(expected);
		}
	});

	test("routes cursor and Ctrl+U/Ctrl+D editing keys to the active Editor", async () => {
		const result = await driveForm(
			{ questions: [{ id: "q", type: "text", prompt: "Q" }] },
			16,
			(component) => {
				for (const character of "abc") component.handleInput(character);
				component.handleInput("\x1b[D");
				component.handleInput("\x15");
				component.handleInput("X");
				component.handleInput("\x04");
				component.handleInput("\r");
				component.handleInput("\r");
			},
		);
		expect(result.answers[0].value).toBe("X");
	});

	test("accepts both raw and Kitty-encoded N option-note shortcuts", async () => {
		for (const noteKey of ["n", "\x1b[110u"]) {
			const result = await driveForm(
				{ questions: [{ id: "q", type: "radio", prompt: "Q", options: [{ label: "A", value: "a" }] }] },
				16,
				(component) => {
					component.handleInput(noteKey);
					component.handleInput("x");
					component.handleInput("\r");
					component.handleInput("\r");
					component.handleInput("\r");
				},
			);
			expect(result.answers[0].optionNotes?.[0].note).toBe("x");
		}
	});

	test("keeps the additional editor cursor and submit control visible on review entry", async () => {
		let review: string[] = [];
		await driveForm(
			{ questions: [{ id: "q", type: "radio", prompt: "Q", body: "Long context ".repeat(30), options: [{ label: "A" }] }] },
			12,
			(component) => {
				component.focused = true;
				component.handleInput("\r");
				review = component.render(40);
				expect(review.join("\n")).toContain(CURSOR_MARKER);
				expect(review.join("\n")).toContain("Press Enter to submit");
				component.handleInput("\x03");
			},
		);
	});
});
