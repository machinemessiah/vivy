import { MutableRefObject, RefObject, useCallback, useEffect, useRef } from "react";
import { TrackAudioData } from "../audio-data";
import { AudioSync, createSmoothClock } from "../audio-sync";
import { DEV } from "../build-stamp";
import { report } from "../dev";
import { canvasColourLabel, canvasContext } from "../canvas-colour";
import { Rgb } from "../colours";
import { createFramePacer, frameRate, renderSize } from "../frame-rate";
import { Preset, PresetFrame } from "../presets";
import { createMiniWindow } from "./mini-window";

// The canvas and its frame loop: size, colours on their way to the new cover's, the clock, and
// preset.draw once per animation frame of the window the canvas is in. Returns the mini window toggle.
export function useFrameLoop(
	canvasRef: RefObject<HTMLCanvasElement>,
	presetRef: MutableRefObject<Preset | undefined>,
	audioRef: { readonly current: TrackAudioData | null },
	coverRef: { readonly current: Rgb[] },
	setMiniOpen: (open: boolean) => void
) {
	const toggleRef = useRef(() => { });
	const devState = DEV || (window as any).mm.D("vivy");

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		// alpha on, so a preset can leave a pixel empty and show the page behind it.
		// a preset that paints every pixel black still looks opaque.
		// the colour space is chosen once, for every preset
		const ctx = canvasContext(canvas, true);
		if (!ctx) return;

		// Spotify's window, or the mini window
		const host = () => canvas.ownerDocument.defaultView ?? window;
		const resize = () => {
			const { w, h } = renderSize(canvas, host().devicePixelRatio);
			// setting a canvas's size wipes it, even to the size it already has
			if (w === canvas.width && h === canvas.height) return;
			// paused, nothing redraws: carry the picture over, stretched, instead of leaving black
			let kept: HTMLCanvasElement | null = null;
			if (!Spicetify.Player.isPlaying() && canvas.width > 1) {
				kept = document.createElement("canvas");
				kept.width = canvas.width;
				kept.height = canvas.height;
				// @why - a default sRGB copy would clamp the headroom on the way through
				canvasContext(kept, true)?.drawImage(canvas, 0, 0);
			}
			canvas.width = w;
			canvas.height = h;
			if (kept) ctx.drawImage(kept, 0, 0, w, h);
		};
		resize();
		if (devState) console.dodgerblue(`[vivy visualizer] canvas ${canvas.width}x${canvas.height}, ${canvasColourLabel(ctx)}`);
		window.addEventListener("resize", resize);
		const boxWatch = typeof ResizeObserver === "function" ? new ResizeObserver(() => resize()) : null;
		boxWatch?.observe(canvas);

		const audioSync = new AudioSync();
		const smoothClock = createSmoothClock();
		let shown = coverRef.current.slice();
		let lastColourAt = performance.now();
		let requestId = 0;
		let requestWindow: Window = window;
		let disposed = false;
		let drawFailed = false;
		const pace = createFramePacer();
		// dev builds: how long draw() took on the CPU and how far apart the drawn frames were, every 240 frames.
		// A 2D canvas defers its raster work, so the frame interval is the honest number; draw time alone understates.
		const probe = { n: 0, draw: 0, drawMax: 0, gap: 0, gapMax: 0, last: 0 };
		const probeFrame = (drawMs: number, now: number) => {
			if (probe.last > 0) {
				const gap = now - probe.last;
				probe.gap += gap;
				probe.gapMax = Math.max(probe.gapMax, gap);
			}
			probe.last = now;
			probe.draw += drawMs;
			probe.drawMax = Math.max(probe.drawMax, drawMs);
			if (++probe.n < 240) return;
			report({ frames: probe.n, drawMs: +(probe.draw / probe.n).toFixed(2), drawMaxMs: +probe.drawMax.toFixed(1), gapMs: +(probe.gap / probe.n).toFixed(2), gapMaxMs: +probe.gapMax.toFixed(1), canvas: `${canvas.width}x${canvas.height}` });
			Object.assign(probe, { n: 0, draw: 0, drawMax: 0, gap: 0, gapMax: 0 });
		};

		const render = () => {
			if (!pace(performance.now(), frameRate())) return schedule();
			const target = coverRef.current;
			// by the clock, not the frame, so a new cover takes as long at 240 Hz as at 60
			const wall = performance.now();
			const colourStep = 1 - Math.exp(-Math.min(0.1, (wall - lastColourAt) / 1000) / 0.6);
			lastColourAt = wall;
			shown = shown.map((d, i) => ({
				r: d.r + (target[i].r - d.r) * colourStep,
				g: d.g + (target[i].g - d.g) * colourStep,
				b: d.b + (target[i].b - d.b) * colourStep
			}));

			const isPlaying = Spicetify.Player.isPlaying();
			const frame: PresetFrame = {
				ctx,
				width: canvas.width,
				height: canvas.height,
				progressSec: smoothClock(Spicetify.Player.getProgress() / 1000, isPlaying, performance.now() / 1000) - audioSync.getLatencySec(),
				isPlaying,
				audio: audioRef.current,
				colorRgb: shown[1],
				palette: shown.slice(0, 3),
				coverColours: shown
			};
			const drawStart = devState ? performance.now() : 0;
			try {
				presetRef.current?.draw(frame);
			} catch (err) {
				// said once; the next frame tries again
				if (!drawFailed) console.error("[visualizer] draw failed", err);
				drawFailed = true;
			}
			if (devState && isPlaying) probeFrame(performance.now() - drawStart, drawStart);
			schedule();
		};
		// a window nobody can see gets no animation frames, so the frame clock is the canvas's window
		const schedule = () => {
			if (disposed) return;
			requestWindow = host();
			requestId = requestWindow.requestAnimationFrame(render);
		};
		const reschedule = () => {
			requestWindow.cancelAnimationFrame(requestId);
			schedule();
		};
		schedule();

		const mini = createMiniWindow(canvas, {
			onResize: resize,
			onMove: open => {
				resize();
				reschedule();
				setMiniOpen(open);
			}
		});
		toggleRef.current = mini.toggle;

		return () => {
			window.removeEventListener("resize", resize);
			boxWatch?.disconnect();
			toggleRef.current = () => {};
			disposed = true;
			mini.close();
			requestWindow.cancelAnimationFrame(requestId);
			audioSync.dispose();
			// frees the backing store now rather than whenever the detached canvas is collected
			canvas.width = canvas.height = 0;
		};
	}, []);

	return useCallback(() => toggleRef.current(), []);
}
