type HDRColorSpace = "rec2100-pq" | "rec2100-linear" | "rec2100-hlg" | "display-p3-linear" | PredefinedColorSpace;

interface HDRCanvasRenderingContext2DSettings extends Omit<CanvasRenderingContext2DSettings, "colorSpace"> {
	colorSpace?: HDRColorSpace;
	colorType?: "float16" | "unorm8"; // Chrome 133+
	pixelFormat?: "float16" | "uint8"; // Chrome < 133
}

interface HTMLCanvasElement {
	configureHighDynamicRange?(options: { mode: "extended" | "standard" }): void;
	getContext(
		contextId: "2d",
		options?: HDRCanvasRenderingContext2DSettings
	): CanvasRenderingContext2D | null;
}