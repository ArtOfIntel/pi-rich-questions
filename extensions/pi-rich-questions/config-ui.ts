import { getSupportedThinkingLevels, type Api, type Model, type ModelThinkingLevel } from "@earendil-works/pi-ai";
import { DynamicBorder, getSelectListTheme, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Input, type SelectItem, SelectList, Text } from "@earendil-works/pi-tui";
import { EXTRACTION_CONFIG_VERSION, type ExtractionConfig, inheritExtractionConfig } from "./extraction-config.js";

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
		await ctx.modelRegistry.refresh();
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
		const help = new Text(theme.fg("dim", "Type to filter • ↑↓/PgUp/PgDn navigate • enter select • esc cancel"), 1, 0);
		let filtered = models;
		let selectedIndex = 0;
		let list: SelectList;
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
		};
		const moveSelection = (delta: number, wrap = false) => {
			if (!filtered.length) return;
			selectedIndex = wrap
				? (selectedIndex + delta + filtered.length) % filtered.length
				: Math.max(0, Math.min(selectedIndex + delta, filtered.length - 1));
			list.setSelectedIndex(selectedIndex);
		};
		rebuildList();

		return {
			get focused() { return input.focused; },
			set focused(value: boolean) { input.focused = value; },
			render(width: number) {
				return [
					...topBorder.render(width),
					...title.render(width),
					...prompt.render(width),
					...input.render(Math.max(1, width - 2)).map((line) => ` ${line}`),
					...list.render(width),
					...help.render(width),
					...bottomBorder.render(width),
				];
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
		};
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
