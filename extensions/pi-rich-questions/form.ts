import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { Editor, type EditorTheme, Key, matchesKey } from "@earendil-works/pi-tui";
import { allRequiredAnswered, buildAnswers, createFormState, optionNote, setOptionNote, setRadioCustom, setRadioOption, toggleCheckboxOption } from "./form-state.js";
import { renderQuestionScreen, renderSubmitScreen, type EditingKind } from "./form-view.js";
import { applyViewport, clampScrollTop } from "./layout.js";
import { normalize } from "./normalize.js";
import { forwardMouse, type RichMouseEvent, type RichMouseResult } from "./tui-compat.js";
import type { NormalizedQuestion, RichAskInput, RichFormResult } from "./types.js";

function makeEditorTheme(theme: Theme): EditorTheme {
	return {
		borderColor: (text) => theme.fg("accent", text),
		selectList: {
			selectedPrefix: (text: string) => theme.fg("accent", text),
			selectedText: (text: string) => theme.fg("accent", text),
			description: (text: string) => theme.fg("muted", text),
			scrollInfo: (text: string) => theme.fg("dim", text),
			noMatch: (text: string) => theme.fg("warning", text),
		},
	};
}

export async function runRichForm(ctx: ExtensionContext, input: RichAskInput): Promise<RichFormResult> {
	if (ctx.mode !== "tui") throw new Error(`ask_rich_questions requires Pi TUI mode; current mode is ${ctx.mode}`);
	const normalized = normalize(input);
	const questions = normalized.questions;
	if (questions.length === 0) {
		return { title: normalized.title, description: normalized.description, questions, answers: [], cancelled: true };
	}

	return ctx.ui.custom<RichFormResult>((tui, theme, keybindings, done) => {
		const state = createFormState(questions);
		const cursorByQuestion = questions.map(() => 0);
		let current = 0;
		let submitMode = false;
		let editingKind: EditingKind = questions[0].type === "text" ? "text" : null;
		let showHelp = false;
		let scrollTop = 0;
		let followActive = true;
		let lastLineCount = 0;
		let lastContentRows = 1;
		let lastOverflow = false;
		let lastWidth = 1;
		let lastScreen: ReturnType<typeof renderQuestionScreen> | ReturnType<typeof renderSubmitScreen> | undefined;
		const editor = new Editor(tui, makeEditorTheme(theme));
		if (editingKind === "text") editor.setText(state.text.get(questions[0].id) ?? "");

		const question = (): NormalizedQuestion => questions[current];
		const cursor = (): number => cursorByQuestion[current] ?? 0;
		const optionCount = (candidate: NormalizedQuestion): number => candidate.options.length + (candidate.allowOther ? 1 : 0);

		const requestRender = (shouldFollow = true) => {
			followActive = shouldFollow;
			if (shouldFollow) scrollTop = Math.max(0, scrollTop);
			tui.requestRender();
		};

		const saveEditorValue = (value: string) => {
			if (editingKind === "additional") state.additionalText = value;
			else if (editingKind === "text") {
				if (value.trim()) state.text.set(question().id, value);
				else state.text.delete(question().id);
			} else if (editingKind === "other") {
				if (question().type === "radio") setRadioCustom(state, question(), value);
				else if (value.trim()) state.custom.set(question().id, value.trim());
				else state.custom.delete(question().id);
			} else if (editingKind === "note") {
				setOptionNote(state, question().id, cursor(), value);
			}
		};

		const saveEditor = () => saveEditorValue(editor.getText());

		const loadQuestionEditor = () => {
			if (question().type === "text") {
				editingKind = "text";
				editor.setText(state.text.get(question().id) ?? "");
			} else {
				editingKind = null;
				editor.setText("");
			}
		};

		const go = (index: number) => {
			saveEditor();
			current = Math.max(0, Math.min(questions.length - 1, index));
			submitMode = false;
			loadQuestionEditor();
			scrollTop = 0;
			requestRender(true);
		};

		const enterSubmitMode = () => {
			saveEditor();
			submitMode = true;
			editingKind = "additional";
			editor.setText(state.additionalText);
			scrollTop = 0;
			requestRender(true);
		};

		const finish = (cancelled: boolean) => {
			saveEditor();
			done({
				title: normalized.title,
				description: normalized.description,
				questions,
				answers: buildAnswers(state, questions),
				additionalText: state.additionalText,
				cancelled,
			});
		};

		const advance = () => {
			if (current < questions.length - 1) go(current + 1);
			else enterSubmitMode();
		};

		const startOther = () => {
			editingKind = "other";
			editor.setText(state.custom.get(question().id) ?? "");
			requestRender(true);
		};

		const startNote = () => {
			if (question().type === "text" || cursor() >= question().options.length) return;
			editingKind = "note";
			editor.setText(optionNote(state, question().id, cursor()));
			requestRender(true);
		};

		const scrollBy = (delta: number) => {
			scrollTop = clampScrollTop(scrollTop + delta, lastLineCount, lastContentRows);
			requestRender(false);
		};

		const submitEditor = (value: string) => {
			const submittedKind = editingKind;
			saveEditorValue(value);
			editingKind = null;
			if (submittedKind === "additional") {
				if (allRequiredAnswered(state, questions)) finish(false);
				else {
					editingKind = "additional";
					editor.setText(state.additionalText);
					requestRender(true);
				}
			} else if (submittedKind === "text") {
				advance();
			} else if (submittedKind === "other") {
				if (state.custom.get(question().id)?.trim()) advance();
				else {
					editingKind = "other";
					editor.setText("");
					requestRender(true);
				}
			} else if (submittedKind === "note") {
				requestRender(true);
			}
		};

		editor.onChange = (value) => saveEditorValue(value);
		editor.onSubmit = submitEditor;

		const handleInput = (data: string) => {
			if (matchesKey(data, Key.ctrl("c"))) {
				finish(true);
				return;
			}
			if (keybindings.matches(data, "tui.select.cancel")) {
				if (editingKind) {
					saveEditor();
					editingKind = null;
					requestRender(true);
				} else finish(true);
				return;
			}
			if (matchesKey(data, Key.ctrl("h"))) {
				showHelp = !showHelp;
				requestRender(true);
				return;
			}
			if (keybindings.matches(data, "tui.select.pageUp")) {
				scrollBy(-Math.max(1, lastContentRows - 2));
				return;
			}
			if (keybindings.matches(data, "tui.select.pageDown")) {
				scrollBy(Math.max(1, lastContentRows - 2));
				return;
			}
			if (!editingKind && matchesKey(data, Key.home)) {
				scrollTop = 0;
				requestRender(false);
				return;
			}
			if (!editingKind && matchesKey(data, Key.end)) {
				scrollTop = Math.max(0, lastLineCount - lastContentRows);
				requestRender(false);
				return;
			}

			if (matchesKey(data, Key.tab) || (!editingKind && matchesKey(data, Key.right))) {
				if (submitMode) return;
				saveEditor();
				advance();
				return;
			}
			if (matchesKey(data, Key.shift("tab")) || (!editingKind && matchesKey(data, Key.left))) {
				if (submitMode) go(questions.length - 1);
				else if (current > 0) go(current - 1);
				return;
			}

			if (submitMode) {
				if (editingKind === null && keybindings.matches(data, "tui.input.submit") && allRequiredAnswered(state, questions)) {
					finish(false);
					return;
				}
				if (editingKind === null) {
					editingKind = "additional";
					editor.setText(state.additionalText);
				}
				editor.handleInput(data);
				state.additionalText = editor.getText();
				requestRender(true);
				return;
			}

			if (editingKind) {
				editor.handleInput(data);
				saveEditor();
				requestRender(true);
				return;
			}

			const activeQuestion = question();
			if (activeQuestion.type === "text") {
				editingKind = "text";
				editor.setText(state.text.get(activeQuestion.id) ?? "");
				editor.handleInput(data);
				saveEditor();
				requestRender(true);
				return;
			}
			if (matchesKey(data, "n")) {
				startNote();
				return;
			}
			if (keybindings.matches(data, "tui.select.up")) {
				cursorByQuestion[current] = Math.max(0, cursor() - 1);
				requestRender(true);
				return;
			}
			if (keybindings.matches(data, "tui.select.down")) {
				cursorByQuestion[current] = Math.min(Math.max(0, optionCount(activeQuestion) - 1), cursor() + 1);
				requestRender(true);
				return;
			}
			if (activeQuestion.type === "checkbox" && matchesKey(data, Key.space)) {
				if (cursor() === activeQuestion.options.length && activeQuestion.allowOther) startOther();
				else {
					toggleCheckboxOption(state, activeQuestion, cursor());
					requestRender(true);
				}
				return;
			}
			if (keybindings.matches(data, "tui.select.confirm")) {
				if (cursor() === activeQuestion.options.length && activeQuestion.allowOther) {
					startOther();
					return;
				}
				if (activeQuestion.type === "radio") setRadioOption(state, activeQuestion, cursor());
				advance();
			}
		};

		const handleMouse = (event: RichMouseEvent): RichMouseResult | undefined => {
			if (event.type === "wheel" && event.wheelDelta) {
				scrollBy(event.wheelDelta);
				return { handled: true, render: true };
			}
			if (!lastScreen || (lastOverflow && event.y >= lastContentRows)) return undefined;

			const sourceY = event.y + scrollTop;
			const editorRegion = lastScreen.editorRegion;
			if (editorRegion && sourceY >= editorRegion.start && sourceY <= editorRegion.end) {
				if (event.type !== "click" || event.button !== "left") return undefined;
				if (submitMode && editingKind === null) editingKind = "additional";
				else if (!submitMode && question().type === "text" && editingKind === null) editingKind = "text";
				const forwarded = forwardMouse(editor, {
					...event,
					x: event.x - editorRegion.indent,
					y: sourceY - editorRegion.start,
					width: Math.max(1, lastWidth - 4),
					height: editorRegion.end - editorRegion.start + 1,
				});
				saveEditor();
				requestRender(true);
				return { ...forwarded, handled: true, focus: true, render: forwarded?.render ?? true };
			}

			if (submitMode || question().type === "text" || (event.type !== "press" && event.type !== "click")) {
				return undefined;
			}
			const region = lastScreen.optionRegions.find((candidate) => sourceY >= candidate.start && sourceY <= candidate.end);
			if (!region || event.button !== "left") return undefined;
			if (editingKind) {
				saveEditor();
				editingKind = null;
			}
			cursorByQuestion[current] = region.index;
			if (event.type === "press") return { handled: true, focus: true, render: false };

			const activeQuestion = question();
			if (region.index === activeQuestion.options.length && activeQuestion.allowOther) {
				startOther();
			} else if (activeQuestion.type === "checkbox") {
				toggleCheckboxOption(state, activeQuestion, region.index);
				requestRender(true);
			} else {
				setRadioOption(state, activeQuestion, region.index);
				advance();
			}
			return { handled: true, focus: true, render: true };
		};

		const component = {
			get focused() {
				return editor.focused;
			},
			set focused(value: boolean) {
				editor.focused = value;
			},
			handleInput,
			handleMouse,
			invalidate() {
				editor.invalidate();
			},
			render(width: number) {
				const safeWidth = Math.max(1, width);
				lastWidth = safeWidth;
				const editorLines = editor.render(Math.max(1, safeWidth - 4));
				const screen = submitMode
					? renderSubmitScreen({ normalized, state, showHelp, allRequiredAnswered: allRequiredAnswered(state, questions), editorLines, editingKind, width: safeWidth, theme })
					: renderQuestionScreen({ normalized, state, current, cursor: cursor(), editingKind, showHelp, editorLines, width: safeWidth, theme });
				lastScreen = screen;
				lastLineCount = screen.lines.length;
				const height = Math.max(1, tui.terminal.rows - 2);
				const viewport = applyViewport({ ...screen, width: safeWidth, height, scrollTop, followActive });
				scrollTop = viewport.scrollTop;
				lastContentRows = viewport.contentRows;
				lastOverflow = viewport.overflow;
				return viewport.lines;
			},
		};
		return component;
	}, {
		overlay: true,
		overlayOptions: {
			anchor: "center",
			width: "100%",
			maxHeight: "100%",
		},
	});
}
