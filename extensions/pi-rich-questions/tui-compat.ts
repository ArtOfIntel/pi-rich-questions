/**
 * Structural copies of Pi 0.85's normalized mouse types.
 *
 * Pi 0.84.4 is the package's minimum runtime and does not expose these types,
 * so keeping them local lets the same build feature-detect mouse-capable 0.85
 * components without importing a symbol that older hosts do not provide.
 */
export interface RichMouseEvent {
	type: "press" | "release" | "move" | "drag" | "click" | "wheel";
	button: "left" | "middle" | "right" | "none";
	x: number;
	y: number;
	screenX: number;
	screenY: number;
	width: number;
	height: number;
	shift: boolean;
	alt: boolean;
	ctrl: boolean;
	wheelDelta?: number;
	clickCount?: number;
}

export interface RichMouseResult {
	handled?: boolean;
	capture?: boolean;
	focus?: boolean;
	render?: boolean;
}

interface MouseCapable {
	handleMouse?: (event: RichMouseEvent) => RichMouseResult | undefined;
}

export function forwardMouse(component: unknown, event: RichMouseEvent): RichMouseResult | undefined {
	const target = component as MouseCapable;
	return target.handleMouse?.call(component, event);
}
