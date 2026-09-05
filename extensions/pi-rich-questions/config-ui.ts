import { getSupportedThinkingLevels, type Api, type Model, type ModelThinkingLevel } from "@earendil-works/pi-ai";
import { DynamicBorder, getSelectListTheme, keyText, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Input, type SelectItem, SelectList, Text } from "@earendil-works/pi-tui";
import { EXTRACTION_CONFIG_VERSION, type ExtractionConfig, inheritExtractionConfig } from "./extraction-config.js";
import { forwardMouse, type RichMouseEvent, type RichMouseResult } from "./tui-compat.js";

const INHERIT_CHOICE = "Use session model with low extraction thinking (recommended)";
const CUSTOM_CHOICE = "Choose a dedicated extraction model";
const CANCEL_CHOICE = "Cancel";

function modelSearchText(model: Model<Api>): string {
	return `${model.provider}/${model.id} ${model.name ?? ""}`.toLowerCase();
}

export function filterExtractionModels(models: Model<Api>[], query: string): Model<Api>[] {
	const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
	if (!terms.length) return models;
	return models.filter((model) => {
		const searchable = modelSearchText(model);
		return terms.every((term) => searchable.includes(term));
	});
}

async function pickExtractionModel(ctx: ExtensionContext): Promise<Model<Api> | null> {
	try {
		const result = await ctx.modelRegistry.refresh({ signal: AbortSignal.timeout(5_000) });
		if (result.aborted) {
			ctx.ui.notify("Model refresh timed out; showing the current model list", "warning");
		} else if (result.errors.size) {
			const providers = [...result.errors.keys()].sort().join(", ");
			ctx.ui.notify(`Could not refresh ${providers}; showing the current model list`, "warning");
		}
	} catch (error) {
		ctx.ui.notify(`Could not refresh models: ${(error as Error).message}; showing the current model list`, "warning");
	}
	const models = ctx.modelRegistry.getAvailable().slice().sort((left, right) =>
		left.provider.localeCompare(right.provider) || left.id.localeCompare(right.id),
	);
	if (!models.length) {
		ctx.ui.notify("No authenticated models are currently available", "error");
		return null;
	}

	return ctx.ui.custom<Model<Api> | null>((tui, theme, keybindings, done) => {
		const input = new Input();
		input.focused = true;
		const topBorder = new DynamicBorder((text: string) => theme.fg("accent", text));
		const bottomBorder = new DynamicBorder((text: string) => theme.fg("accent", text));
		const title = new Text(theme.fg("accent", theme.bold("Choose extraction model")), 1, 0);
		const prompt = new Text(theme.fg("muted", "Search by provider, model ID, or name:"), 1, 0);
		const help = new Text(theme.fg("dim", `Type to filter • ${keyText("tui.select.up")}/${keyText("tui.select.down")} and ${keyText("tui.select.pageUp")}/${keyText("tui.select.pageDown")} navigate • ${keyText("tui.select.confirm")} select • ${keyText("tui.select.cancel")} cancel`), 1, 0);
		let filtered = models;
		let selectedIndex = 0;
		let list: SelectList;
		let inputRow = 0;
		let inputHeight = 1;
		let listRow = 0;
		let listHeight = 0;
		let lastWidth = 1;
		const pageSize = Math.max(3, Math.min(12, tui.terminal.rows - 8));

		const rebuildList = () => {
			const items: SelectItem[] = filtered.map((model) => ({
				value: `${model.provider}/${model.id}`,
				label: `${model.provider}/${model.id}`,
				description: model.name,
			}));
			selectedIndex = Math.max(0, Math.min(selectedIndex, items.length - 1));
			list = new SelectList(items, pageSize, getSelectListTheme());
			list.setSelectedIndex(selectedIndex);
			list.onSelectionChange = (item) => {
				selectedIndex = filtered.findIndex((model) => `${model.provider}/${model.id}` === item.value);
			};
			list.onSelect = (item) => {
				const selected = filtered.find((model) => `${model.provider}/${model.id}` === item.value);
				if (selected) done(selected);
			};
		};
		const moveSelection = (delta: number, wrap = false) => {
			if (!filtered.length) return;
			selectedIndex = wrap
				? (selectedIndex + delta + filtered.length) % filtered.length
				: Math.max(0, Math.min(selectedIndex + delta, filtered.length - 1));
			list.setSelectedIndex(selectedIndex);
		};
		rebuildList();

		const component = {
			get focused() { return input.focused; },
			set focused(value: boolean) { input.focused = value; },
			render(width: number) {
				lastWidth = Math.max(1, width);
				const topLines = topBorder.render(lastWidth);
				const titleLines = title.render(lastWidth);
				const promptLines = prompt.render(lastWidth);
				const inputLines = input.render(Math.max(1, lastWidth - 2)).map((line) => ` ${line}`);
				const listLines = list.render(lastWidth);
				inputRow = topLines.length + titleLines.length + promptLines.length;
				inputHeight = inputLines.length;
				listRow = inputRow + inputHeight;
				listHeight = listLines.length;
				return [...topLines, ...titleLines, ...promptLines, ...inputLines, ...listLines, ...help.render(lastWidth), ...bottomBorder.render(lastWidth)];
			},
			invalidate() {
				input.invalidate();
				list.invalidate();
			},
			handleInput(data: string) {
				if (keybindings.matches(data, "tui.select.pageUp")) moveSelection(-pageSize);
				else if (keybindings.matches(data, "tui.select.pageDown")) moveSelection(pageSize);
				else if (keybindings.matches(data, "tui.select.up")) moveSelection(-1, true);
				else if (keybindings.matches(data, "tui.select.down")) moveSelection(1, true);
				else if (keybindings.matches(data, "tui.select.confirm")) {
					const selected = filtered[selectedIndex];
					if (selected) done(selected);
				} else if (keybindings.matches(data, "tui.select.cancel")) done(null);
				else {
					input.handleInput(data);
					filtered = filterExtractionModels(models, input.getValue());
					selectedIndex = 0;
					rebuildList();
				}
				tui.requestRender();
			},
			handleMouse(event: RichMouseEvent): RichMouseResult | undefined {
				if (event.y >= inputRow && event.y < inputRow + inputHeight) {
					const result = forwardMouse(input, {
						...event,
						x: event.x - 1,
						y: event.y - inputRow,
						width: Math.max(1, lastWidth - 2),
						height: inputHeight,
					});
					if (result) tui.requestRender();
					return result ? { ...result, handled: true, focus: true } : undefined;
				}
				if (event.y < listRow || event.y >= listRow + listHeight || !filtered.length) return undefined;
				const localEvent = { ...event, y: event.y - listRow, width: lastWidth, height: listHeight };
				const forwarded = forwardMouse(list, localEvent);
				if (forwarded) {
					tui.requestRender();
					return { ...forwarded, handled: true, focus: true };
				}

				if (event.type === "wheel" && event.wheelDelta) {
					moveSelection(event.wheelDelta < 0 ? -1 : 1);
					tui.requestRender();
					return { handled: true, focus: true, render: true };
				}
				if (event.type !== "click" || event.button !== "left") return undefined;
				const start = Math.max(0, Math.min(selectedIndex - Math.floor(pageSize / 2), filtered.length - pageSize));
				const clicked = start + localEvent.y;
				if (clicked < start || clicked >= Math.min(start + pageSize, filtered.length)) return undefined;
				selectedIndex = clicked;
				list.setSelectedIndex(selectedIndex);
				done(filtered[selectedIndex]);
				return { handled: true, focus: true, render: true };
			},
		};
		return component;
	}, {
		overlay: true,
		overlayOptions: { anchor: "center", width: "90%", maxHeight: "100%" },
	});
}

function thinkingChoiceLabel(level: ModelThinkingLevel): string {
	if (level === "low") return "low — recommended for speed and lower cost";
	if (level === "off") return "off — fastest, when supported by the model";
	return level;
}

async function pickThinkingLevel(ctx: ExtensionContext, model: Model<Api>): Promise<ModelThinkingLevel | null> {
	const supported = getSupportedThinkingLevels(model);
	const ordered = supported.slice().sort((left, right) => {
		const order: ModelThinkingLevel[] = ["low", "off", "minimal", "medium", "high", "xhigh", "max"];
		return order.indexOf(left) - order.indexOf(right);
	});
	const labels = ordered.map(thinkingChoiceLabel);
	const selected = await ctx.ui.select(
		"Thinking level for question extraction (low is recommended)",
		labels,
	);
	if (!selected) return null;
	return ordered[labels.indexOf(selected)] ?? null;
}

export async function promptExtractionConfig(ctx: ExtensionContext, firstRun: boolean): Promise<ExtractionConfig | null> {
	const title = firstRun
		? "How should Pi Rich Questions extract questions?"
		: "Pi Rich Questions extraction settings";
	const choice = await ctx.ui.select(title, [INHERIT_CHOICE, CUSTOM_CHOICE, CANCEL_CHOICE]);
	if (!choice || choice === CANCEL_CHOICE) return null;
	if (choice === INHERIT_CHOICE) return inheritExtractionConfig();

	const model = await pickExtractionModel(ctx);
	if (!model) return null;
	const thinkingLevel = await pickThinkingLevel(ctx, model);
	if (!thinkingLevel) return null;
	return {
		version: EXTRACTION_CONFIG_VERSION,
		mode: "custom",
		provider: model.provider,
		model: model.id,
		thinkingLevel,
	};
}
