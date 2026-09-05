import { describe, expect, test } from "bun:test";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER, Editor, matchesKey } from "@earendil-works/pi-tui";
import { promptExtractionConfig } from "../extensions/pi-rich-questions/config-ui.js";
import richQuestions from "../extensions/index.js";
import { runRichForm } from "../extensions/pi-rich-questions/form.js";

initTheme(undefined, false);

function registrations() {
	const tools: any[] = [];
	const commands = new Map<string, any>();
	const sentMessages: any[] = [];
	const sentUserMessages: any[] = [];
	richQuestions({
		registerTool(tool: any) { tools.push(tool); },
		registerCommand(name: string, command: any) { commands.set(name, command); },
		sendMessage(message: any, options: any) { sentMessages.push({ message, options }); },
		sendUserMessage(content: any, options?: any) { sentUserMessages.push({ content, options }); },
	} as any);
	return { tools, commands, sentMessages, sentUserMessages };
}

const theme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	italic: (text: string) => text,
	strikethrough: (text: string) => text,
	underline: (text: string) => text,
} as any;

const keybindings = {
	matches(data: string, binding: string) {
		if (binding === "tui.select.pageUp") return matchesKey(data, "pageUp");
		if (binding === "tui.select.pageDown") return matchesKey(data, "pageDown");
		if (binding === "tui.select.confirm") return data === "\r";
		if (binding === "tui.select.cancel") return data === "\x1b" || data === "\x03";
		if (binding === "tui.select.up") return data === "\x1b[A";
		if (binding === "tui.select.down") return data === "\x1b[B";
		return false;
	},
};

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
					Promise.resolve(factory(tui, theme, keybindings, resolve)).then((component: any) => {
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
		expect(tools[0].executionMode).toBe("sequential");
		expect(tools[0].constrainedSampling).toEqual({ type: "json_schema", strict: "prefer" });
		expect(commands.has("rich-questions")).toBe(true);
		expect(commands.get("rich-questions").getArgumentCompletions("").map((item: any) => item.value)).toEqual(["config", "reset"]);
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

	test("rich-questions rejects RPC before inspecting session or extraction models", async () => {
		const { commands } = registrations();
		const notifications: string[] = [];
		await commands.get("rich-questions").handler("", {
			mode: "rpc",
			ui: { notify(message: string) { notifications.push(message); } },
			get sessionManager() { throw new Error("must not inspect session"); },
			get modelRegistry() { throw new Error("must not inspect models"); },
		});
		expect(notifications[0]).toContain("requires Pi TUI mode");
	});

	test("hands an accepted empty-session demo request to the agent naturally", async () => {
		const { commands, sentMessages, sentUserMessages } = registrations();
		const confirmations: Array<[string, string]> = [];
		let customCalled = false;
		await commands.get("rich-questions").handler("", {
			mode: "tui",
			sessionManager: { getBranch() { return []; } },
			get model() { throw new Error("demo handoff must not inspect the session model"); },
			get modelRegistry() { throw new Error("demo handoff must not inspect extraction models"); },
			ui: {
				confirm(title: string, message: string) {
					confirmations.push([title, message]);
					return Promise.resolve(true);
				},
				custom() { customCalled = true; },
				notify() {},
			},
		});

		expect(confirmations).toHaveLength(1);
		expect(confirmations[0][0]).toContain("Pi Rich Questions");
		expect(customCalled).toBe(false);
		expect(sentMessages).toEqual([]);
		expect(sentUserMessages).toEqual([{ content: "demo pi-rich-questions", options: undefined }]);
	});

	test("declining the empty-session demo gives a quiet usage hint", async () => {
		const { commands, sentMessages, sentUserMessages } = registrations();
		const notifications: Array<[string, string]> = [];
		let customCalled = false;
		await commands.get("rich-questions").handler("", {
			mode: "tui",
			sessionManager: { getBranch() { return []; } },
			get model() { throw new Error("decline path must not inspect the session model"); },
			get modelRegistry() { throw new Error("decline path must not inspect extraction models"); },
			ui: {
				confirm() { return Promise.resolve(false); },
				custom() { customCalled = true; },
				notify(message: string, level: string) { notifications.push([message, level]); },
			},
		});

		expect(customCalled).toBe(false);
		expect(sentMessages).toEqual([]);
		expect(sentUserMessages).toEqual([]);
		expect(notifications).toEqual([[expect.stringContaining("run /rich-questions after an assistant response"), "info"]]);
	});

	test("first-run setup stays concise and supports searchable model selection", async () => {
		const models = [
			{ provider: "openai", id: "gpt-fast", name: "Fast GPT", reasoning: true },
			{ provider: "anthropic", id: "claude-small", name: "Claude Small", reasoning: true },
		] as any[];
		let selectCount = 0;
		let customOptions: any;
		let setupOptions: string[] = [];
		let thinkingOptions: string[] = [];
		const config = await promptExtractionConfig({
			modelRegistry: {
				async refresh() { return { aborted: false, errors: new Map() }; },
				getAvailable() { return models; },
			},
			ui: {
				select(_title: string, options: string[]) {
					selectCount++;
					if (selectCount === 1) {
						setupOptions = options;
						return Promise.resolve(options.find((option) => option.startsWith("Choose")));
					}
					thinkingOptions = options;
					return Promise.resolve(options[0]);
				},
				custom(factory: any, options: any) {
					customOptions = options;
					return new Promise((resolve, reject) => {
						const tui = { terminal: { rows: 20, columns: 80 }, requestRender() {} };
						Promise.resolve(factory(tui, theme, keybindings, resolve)).then((component: any) => {
							try {
								for (const character of "claude") component.handleInput(character);
								component.handleInput("\r");
							} catch (error) { reject(error); }
						}, reject);
					});
				},
				notify() {},
			},
		} as any, true);

		expect(config).toEqual({
			version: 1,
			mode: "custom",
			provider: "anthropic",
			model: "claude-small",
			thinkingLevel: "low",
		});
		expect(setupOptions[0]).toContain("session model with low extraction thinking");
		expect(thinkingOptions[0]).toStartWith("low — recommended");
		expect(customOptions).toEqual({
			overlay: true,
			overlayOptions: { anchor: "center", width: "90%", maxHeight: "100%" },
		});
	});

	test("moves the searchable model picker with Page Up and Page Down injected bindings", async () => {
		const models = Array.from({ length: 20 }, (_, index) => ({
			provider: "provider",
			id: `model-${String(index).padStart(2, "0")}`,
			name: `Model ${index}`,
			reasoning: true,
		})) as any[];
		let selectCount = 0;
		const config = await promptExtractionConfig({
			modelRegistry: {
				async refresh() { return { aborted: false, errors: new Map() }; },
				getAvailable() { return models; },
			},
			ui: {
				select(_title: string, options: string[]) {
					selectCount++;
					return Promise.resolve(selectCount === 1 ? options[1] : options[0]);
				},
				custom(factory: any) {
					return new Promise((resolve, reject) => {
						const tui = { terminal: { rows: 20, columns: 80 }, requestRender() {} };
						Promise.resolve(factory(tui, theme, keybindings, resolve)).then((component: any) => {
							try {
								component.handleInput("\x1b[6~");
								component.handleInput("\x1b[6~");
								component.handleInput("\x1b[5~");
								component.handleInput("\r");
							} catch (error) { reject(error); }
						}, reject);
					});
				},
				notify() {},
			},
		} as any, false);

		expect(config).toMatchObject({ provider: "provider", model: "model-07" });
	});

	test("reports partial model refresh errors and continues with cached models", async () => {
		const notifications: Array<[string, string]> = [];
		let selectCount = 0;
		const config = await promptExtractionConfig({
			modelRegistry: {
				async refresh(options: any) {
					expect(options.signal).toBeInstanceOf(AbortSignal);
					return { aborted: false, errors: new Map([["dynamic-provider", new Error("offline")]]) };
				},
				getAvailable() { return [{ provider: "cached", id: "model", reasoning: true }]; },
			},
			ui: {
				select(_title: string, options: string[]) {
					selectCount++;
					return Promise.resolve(selectCount === 1 ? options[1] : options[0]);
				},
				custom(factory: any) {
					return new Promise((resolve) => {
						const tui = { terminal: { rows: 20, columns: 80 }, requestRender() {} };
						const component = factory(tui, theme, keybindings, resolve);
						component.render(80);
						component.handleInput("\r");
					});
				},
				notify(message: string, level: string) { notifications.push([message, level]); },
			},
		} as any, false);

		expect(config).toMatchObject({ provider: "cached", model: "model" });
		expect(notifications).toContainEqual([expect.stringContaining("dynamic-provider"), "warning"]);
	});

	test("reports an aborted model refresh without waiting indefinitely", async () => {
		const notifications: Array<[string, string]> = [];
		const config = await promptExtractionConfig({
			modelRegistry: {
				async refresh() { return { aborted: true, errors: new Map() }; },
				getAvailable() { return []; },
			},
			ui: {
				select(_title: string, options: string[]) { return Promise.resolve(options[1]); },
				notify(message: string, level: string) { notifications.push([message, level]); },
			},
		} as any, false);

		expect(config).toBeNull();
		expect(notifications).toContainEqual([expect.stringContaining("timed out"), "warning"]);
		expect(notifications).toContainEqual([expect.stringContaining("No authenticated models"), "error"]);
	});

	test("selects a model with a fullscreen mouse click", async () => {
		const models = [
			{ provider: "provider", id: "first", reasoning: true },
			{ provider: "provider", id: "second", reasoning: true },
		] as any[];
		let selectCount = 0;
		const config = await promptExtractionConfig({
			modelRegistry: {
				async refresh() { return { aborted: false, errors: new Map() }; },
				getAvailable() { return models; },
			},
			ui: {
				select(_title: string, options: string[]) {
					selectCount++;
					return Promise.resolve(selectCount === 1 ? options[1] : options[0]);
				},
				custom(factory: any) {
					return new Promise((resolve) => {
						const tui = { mode: "fullscreen", terminal: { rows: 20, columns: 80 }, requestRender() {} };
						const component = factory(tui, theme, keybindings, resolve);
						const lines = component.render(80);
						const y = lines.findIndex((line: string) => line.includes("provider/second"));
						expect(y).toBeGreaterThanOrEqual(0);
						component.handleMouse(mouseEvent({ type: "click", button: "left", y, width: 80, height: lines.length }));
					});
				},
				notify() {},
			},
		} as any, false);

		expect(config).toMatchObject({ provider: "provider", model: "second" });
	});

	test("supports option-note editing and successful submission", async () => {
		const result = await runRichForm({
			mode: "tui",
			ui: {
				custom(factory: any) {
					return new Promise((resolve, reject) => {
						const tui = { terminal: { rows: 12, columns: 40 }, requestRender() {} };
						Promise.resolve(factory(tui, theme, keybindings, resolve)).then((component: any) => {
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

	test("uses injected navigation and confirmation bindings in the main form", async () => {
		const customBindings = {
			matches(data: string, binding: string) {
				if (binding === "tui.select.down") return data === "j";
				if (binding === "tui.select.up") return data === "k";
				if (binding === "tui.select.confirm") return data === "s";
				if (binding === "tui.select.cancel") return data === "q";
				return false;
			},
		};
		const result = await runRichForm({
			mode: "tui",
			ui: {
				custom(factory: any) {
					return new Promise((resolve) => {
						const tui = { terminal: { rows: 16, columns: 40 }, requestRender() {} };
						const component = factory(tui, theme, customBindings, resolve);
						component.render(40);
						component.handleInput("j");
						component.handleInput("s");
						component.handleInput("\r");
					});
				},
			},
		} as any, {
			questions: [{ id: "q", type: "radio", prompt: "Q", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }] }],
		});
		expect(result.answers[0].value).toBe("b");
	});

	test("supports fullscreen wheel scrolling and clickable options", async () => {
		let before = "";
		let afterWheel = "";
		const result = await runRichForm({
			mode: "tui",
			ui: {
				custom(factory: any) {
					return new Promise((resolve) => {
						const tui = { mode: "fullscreen", terminal: { rows: 10, columns: 40 }, requestRender() {} };
						const component = factory(tui, theme, keybindings, resolve);
						let lines = component.render(40);
						before = lines.join("\n");
						component.handleMouse(mouseEvent({ type: "wheel", button: "none", wheelDelta: -4, width: 40, height: lines.length }));
						afterWheel = component.render(40).join("\n");
						component.handleMouse(mouseEvent({ type: "wheel", button: "none", wheelDelta: 100, width: 40, height: lines.length }));
						lines = component.render(40);
						const y = lines.findIndex((line: string) => line.includes("1. A"));
						expect(y).toBeGreaterThanOrEqual(0);
						component.handleMouse(mouseEvent({ type: "click", button: "left", y, width: 40, height: lines.length }));
						component.handleInput("\r");
						component.handleInput("\r");
					});
				},
			},
		} as any, {
			questions: [{ id: "q", type: "checkbox", prompt: "Long prompt ".repeat(30), options: [{ label: "A", value: "a" }] }],
		});

		expect(afterWheel).not.toBe(before);
		expect(result.answers[0].value).toEqual(["a"]);
	});

	test("forwards fullscreen editor clicks on mouse-capable Pi hosts", async () => {
		const hostSupportsEditorMouse = typeof (Editor.prototype as any).handleMouse === "function";
		const result = await driveForm(
			{ questions: [{ id: "q", type: "text", prompt: "Q", default: "abc" }] },
			16,
			(component) => {
				component.focused = true;
				const lines = component.render(40);
				const y = lines.findIndex((line: string) => line.includes(CURSOR_MARKER));
				expect(y).toBeGreaterThanOrEqual(0);
				const handled = component.handleMouse(mouseEvent({ type: "click", button: "left", x: 2, y, width: 40, height: lines.length }));
				expect(handled).toMatchObject({ handled: true, focus: true });
				component.handleInput("X");
				component.handleInput("\r");
				component.handleInput("\r");
			},
		);
		expect(result.answers[0].value).toBe(hostSupportsEditorMouse ? "Xabc" : "abcX");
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

	test("uses a terminal-width modal overlay and keeps PageUp/PageDown inside the form viewport", async () => {
		let customOptions: any;
		let before = "";
		let afterPageDown = "";
		let afterPageUp = "";
		const result = await runRichForm({
			mode: "tui",
			ui: {
				custom(factory: any, options: any) {
					customOptions = options;
					return new Promise((resolve, reject) => {
						const tui = { terminal: { rows: 8, columns: 40 }, requestRender() {} };
						Promise.resolve(factory(tui, theme, keybindings, resolve)).then((component: any) => {
							try {
								before = component.render(40).join("\n");
								component.handleInput("\x1b[6~");
								afterPageDown = component.render(40).join("\n");
								component.handleInput("\x1b[5~");
								afterPageUp = component.render(40).join("\n");
								component.handleInput("\x03");
							} catch (error) { reject(error); }
						}, reject);
					});
				},
			},
		} as any, {
			questions: [{ id: "q", type: "radio", prompt: "Long prompt ".repeat(80), options: [{ label: "A" }] }],
		});

		expect(result.cancelled).toBe(true);
		expect(customOptions).toEqual({
			overlay: true,
			overlayOptions: { anchor: "center", width: "100%", maxHeight: "100%" },
		});
		expect(afterPageDown).not.toBe(before);
		expect(afterPageUp).toBe(before);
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
				expect(review.join("\n")).toMatch(/Press enter to submit/i);
				component.handleInput("\x03");
			},
		);
	});
});

function mouseEvent(overrides: Record<string, unknown> = {}) {
	return {
		type: "click",
		button: "left",
		x: 1,
		y: 0,
		screenX: 1,
		screenY: 0,
		width: 40,
		height: 10,
		shift: false,
		alt: false,
		ctrl: false,
		...overrides,
	};
}
