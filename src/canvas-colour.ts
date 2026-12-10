// The 2D canvas the picture is drawn on. Its colour space is fixed by the first getContext, so every
// preset shares one choice, made once: HDR where the display has it, Display P3 where it is only wide, sRGB otherwise.
//
// HDR is Display P3 stored as float16 with extended tone mapping. 1 stays SDR white, and lighter (the glow,
// the strands) may pass it; Chrome presents that headroom as PQ. The buffer is not rec2100-pq.
// @why - lighter adds the stored channels. In PQ, SDR white is about 0.58, so one overlap jumps thousands of nits
// and this panel's one stop of headroom tone-maps flat.

type Space = {
	colorSpace?: HDRColorSpace;
	colorType?: "unorm8" | "float16";
	pixelFormat?: undefined | "uint8" | "float16";
	toneMapping?: { mode: "standard" | "extended" };
};

type ContextAttrs = {
	colorSpace?: string;
	colorType?: string;
	pixelFormat?: string;
	toneMapping?: { mode?: string };
};

// @what - Display P3, float16, extended: values past 1 are headroom above SDR white
// @note - if the notification says "float16 extended" and highlights still sit at paper white, the one change
// is colorSpace: "display-p3-linear". That also changes how gradients and alpha blend.
const HDR: Space = { colorSpace: "rec2100-pq", colorType: "float16", pixelFormat: "float16", toneMapping: { mode: "extended" } };
// @what - Display P3, 8-bit: the wide gamut, still clamped at white
const P3: Space = { colorSpace: "display-p3", colorType: "float16", pixelFormat: "float16", toneMapping: { mode: "extended" } };
const sRGB: Space = { colorSpace: "srgb" };

const attrsOf = (ctx: CanvasRenderingContext2D): ContextAttrs | null =>
	(ctx as unknown as { getContextAttributes?: () => ContextAttrs }).getContextAttributes?.() ?? null;

// getContext falls back without saying so: a returned context is not proof the space was accepted
const accepts = (space: Space): boolean => {
	if (typeof document === "undefined") return false;
	const canvas = document.createElement("canvas");
	try {
		const ctx = canvas.getContext("2d", { alpha: true, ...space } as CanvasRenderingContext2DSettings) as CanvasRenderingContext2D;
		const attrs = attrsOf(ctx);
		const got = ctx && attrs;
		console.goldenrod(`[vivy accepts(${space.colorSpace})] ctx, attrs, got`, ctx, attrs, got);
		if (!got) return false;
		if (space.colorSpace && got.colorSpace !== space.colorSpace) return false;
		if (space.colorType && got.colorType !== space.colorType) return false;
		if (space.toneMapping && got.toneMapping?.mode !== space.toneMapping.mode) return false;
		return true;
	} catch {
		return false;
	} finally {
		// a canvas sized 0x0 gives its buffer back now, not at the next collection
		canvas.width = canvas.height = 0;
	}
};

const media = (query: string) => {
	if (typeof matchMedia !== "function") return false;
	try {
		return matchMedia(query).matches;
	} catch {
		return false;
	}
};

let chosen: Space | null = null;
const space = (): Space => {
	if (chosen) return chosen;
	// @why - an SDR display would only tone-map the headroom away, and pay for a float16 buffer to do it
	let mediaResult = media("(dynamic-range: high)");
	let acceptsResult = true; ///accepts(HDR);
	console.teal("[vivy HDR] mediaResult + acceptsResult", mediaResult, acceptsResult);
	if (mediaResult && acceptsResult) {
		chosen = HDR;
	} else {
		mediaResult = media("(color-gamut: p3)");
		acceptsResult = accepts(P3);
		console.deeppink("[vivy P3] mediaResult + acceptsResult", mediaResult, acceptsResult);
		if (mediaResult && acceptsResult) {
			chosen = P3;
		} else {
			mediaResult = media("(color-gamut: srgb)");
			acceptsResult = accepts(sRGB);
			console.cyan("[vivy sRGB] mediaResult + acceptsResult", mediaResult, acceptsResult);
			if (mediaResult && acceptsResult) {
				chosen = sRGB;
			} else {
				console.red("[vivy] no space chosen");
				chosen = {};
			}
		}
	}
	return chosen;
};

// what this context actually is, so a silent fallback shows up in the dev notification
export function canvasColourLabel(ctx: CanvasRenderingContext2D): string {
	const got = attrsOf(ctx);
	return `${got?.colorSpace ?? "srgb"} ${got?.colorType ?? "unorm8"} ${got?.pixelType ?? "uint8"} ${got?.toneMapping?.mode ?? "standard"}`;
}

export function canvasContext(canvas: HTMLCanvasElement, alpha: boolean): CanvasRenderingContext2D | null {
	return canvas.getContext("2d", { alpha, ...space() } as HDRCanvasRenderingContext2DSettings);
}
