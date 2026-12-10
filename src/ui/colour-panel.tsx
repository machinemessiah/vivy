import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Colours, ColourMode, CoverSource, coloursOf, hexToRgb, mmPalette, mmPaletteNames, mmPalettesStamp, rgbToHex, setColours } from "../colours";
import { BEHIND_LYRICS_DEFAULTS, behindLyrics, setBehindLyrics } from "../behind-lyrics";
import { t, tr } from "./text";
import { PRESETS } from "../presets";
import { currentPicture, isDefaultPicture, Picture, PICTURE_DEFAULTS, PICTURE_RANGE, setPicture } from "./picture";
import { columnSpans, labelIsWide, RangeControl } from "./range-control";

// The sections of the knobs panel other than the preset's own knobs: colour, picture, lyrics.
// The colour picker opens beside the panel, because the panel's scrolling would cut it off.

type Hsv = { h: number; s: number; v: number };

const hexToHsv = (hex: string): Hsv => {
	const { r, g, b } = hexToRgb(hex);
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const d = max - min;
	let h = 0;
	if (d > 1e-6) {
		const [rn, gn, bn] = [r / 255, g / 255, b / 255];
		if (max === rn) h = ((gn - bn) / d) % 6;
		else if (max === gn) h = (bn - rn) / d + 2;
		else h = (rn - gn) / d + 4;
		h = (((h / 6) % 1) + 1) % 1;
	}
	return { h, s: max < 1e-6 ? 0 : d / max, v: max };
};

const hsvToHex = ({ h, s, v }: Hsv): string => {
	const f = (n: number) => {
		const k = (n + h * 6) % 6;
		return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
	};
	return rgbToHex({ r: f(5), g: f(3), b: f(1) });
};

// drag inside an element: calls back with the pointer's position across it, 0..1 each way
function useDrag(onMove: (x: number, y: number) => void) {
	return (e: React.PointerEvent<HTMLDivElement>) => {
		const el = e.currentTarget;
		const at = (ev: { clientX: number; clientY: number }) => {
			const r = el.getBoundingClientRect();
			onMove(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
		};
		el.setPointerCapture(e.pointerId);
		at(e);
		const move = (ev: PointerEvent) => at(ev);
		const up = () => {
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerup", up);
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
	};
}

function Picker({ hex, onChange, onRemove, onClose, top, right }: {
	hex: string;
	onChange: (hex: string) => void;
	onRemove: (() => void) | null;
	onClose: () => void;
	top: number;
	right: number;
}) {
	// HSV is kept, not derived from the hex: at zero saturation or brightness the hue is not in the hex
	const [hsv, setHsv] = useState(() => hexToHsv(hex));
	const [text, setText] = useState(hex);
	const set = (next: Hsv) => {
		setHsv(next);
		const h = hsvToHex(next);
		setText(h);
		onChange(h);
	};
	const square = useDrag((x, y) => set({ ...hsv, s: x, v: 1 - y }));
	const strip = useDrag(x => set({ ...hsv, h: Math.min(0.999, x) }));
	const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
	// every change is on screen at once, so there is nothing to confirm: a click anywhere else, or Esc,
	// puts the picker away (a click on its own swatch is the swatch's, which toggles it)
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const doc = box.current?.ownerDocument;
		if (!doc) return;
		const away = (e: MouseEvent) => {
			const target = e.target as Element | null;
			if (box.current?.contains(target) || target?.closest?.(".vivy-swatch")) return;
			onClose();
		};
		const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
		doc.addEventListener("mousedown", away, true);
		doc.addEventListener("keydown", esc, true);
		return () => {
			doc.removeEventListener("mousedown", away, true);
			doc.removeEventListener("keydown", esc, true);
		};
	}, [onClose]);
	return (
		<div className="vivy-picker" ref={box} style={{ top, right }} onMouseDown={e => e.stopPropagation()}>
			<div className="vivy-picker-square" style={{ backgroundColor: pure }} onPointerDown={square}>
				<div className="vivy-picker-dot" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }} />
			</div>
			<div className="vivy-picker-strip" onPointerDown={strip}>
				<div className="vivy-picker-handle" style={{ left: `${hsv.h * 100}%`, background: pure }} />
			</div>
			<div className="vivy-picker-row">
				<span className="vivy-picker-chip" style={{ background: hsvToHex(hsv) }} />
				<input
					value={text}
					spellCheck={false}
					maxLength={7}
					onChange={e => {
						const v = e.target.value.trim();
						setText(v);
						const full = (v.startsWith("#") ? v : "#" + v).toLowerCase();
						if (/^#[0-9a-f]{6}$/.test(full)) {
							setHsv(hexToHsv(full));
							onChange(full);
						}
					}}
				/>
				{onRemove ? <button onClick={onRemove}>{t("colour.remove")}</button> : null}
			</div>
		</div>
	);
}

// where a dragged swatch would land: nearest swatch, before or after its centre, as an index in the list once the dragged one is removed
function dropAt(x: number, y: number, rects: DOMRect[], from: number): { to: number; mark: number; after: boolean } {
	if (!rects.length) return { to: from, mark: from, after: false };
	let mark = 0;
	let best = Infinity;
	for (let i = 0; i < rects.length; i++) {
		const r = rects[i];
		const dx = x - (r.left + r.width / 2);
		const dy = y - (r.top + r.height / 2);
		const d = dx * dx + dy * dy;
		if (d < best) {
			best = d;
			mark = i;
		}
	}
	const r = rects[mark];
	const after = x > r.left + r.width / 2;
	let to = mark + (after ? 1 : 0);
	if (from < to) to -= 1;
	return { to: Math.max(0, Math.min(rects.length - 1, to)), mark, after };
}

const reorderStops = (stops: string[], from: number, to: number): string[] => {
	const next = stops.slice();
	const [held] = next.splice(from, 1);
	next.splice(to, 0, held);
	return next;
};

const PICTURE_KNOBS: (keyof Picture)[] = ["brightness", "contrast", "saturation", "transparency", "scaleY"];

const MODES: ColourMode[] = ["cover", "custom"];

export function ColourSection({ presetId, panel, explain, unexplain }: {
	presetId: string;
	panel: React.RefObject<HTMLDivElement | null>;
	explain: (text: string, row: HTMLElement) => void;
	unexplain: () => void;
}) {
	const [, redraw] = useState(0);
	const [editing, setEditing] = useState<{ i: number; top: number; right: number } | null>(null);
	const [drag, setDrag] = useState<{ from: number; to: number; mark: number; after: boolean } | null>(null);
	const swatches = useRef<HTMLDivElement>(null);
	// a pointer release is also a click: the click must not open the picker a second time, or open it after a drag
	const skipClick = useRef(false);
	const refresh = () => redraw(n => n + 1);
	const set = (patch: Partial<Colours>) => (setColours(presetId, patch), refresh());
	const own = coloursOf(presetId);
	// the picker belongs to the panel: it goes when the panel scrolls it out of reach
	useEffect(() => {
		const p = panel.current;
		if (!p || !editing) return;
		const close = () => setEditing(null);
		p.addEventListener("scroll", close);
		return () => p.removeEventListener("scroll", close);
	}, [editing, panel]);
	// @why - window.mm._PALETTES is filled after the track changes, and other scripts replace it in place
	useEffect(() => {
		let last = mmPalettesStamp();
		let pending: number[] = [];
		const look = () => {
			const next = mmPalettesStamp();
			if (next === last) return;
			last = next;
			refresh();
		};
		const onTrack = () => {
			pending.forEach(id => window.clearTimeout(id));
			look();
			pending = [window.setTimeout(look, 400), window.setTimeout(look, 1500)];
		};
		const view = panel.current?.ownerDocument.defaultView ?? window;
		Spicetify.Player.addEventListener("songchange", onTrack);
		view.addEventListener("dynamic-palette-change", look);
		return () => {
			Spicetify.Player.removeEventListener("songchange", onTrack as (event?: Event) => void);
			view.removeEventListener("dynamic-palette-change", look);
			pending.forEach(id => window.clearTimeout(id));
		};
	}, [panel]);
	const open = (i: number, el: HTMLElement) => {
		const p = panel.current;
		const parent = p?.offsetParent;
		if (!p || !parent) return;
		if (editing?.i === i) return setEditing(null);
		const box = parent.getBoundingClientRect();
		setEditing({ i, top: el.getBoundingClientRect().top - box.top - 8, right: box.right - p.getBoundingClientRect().left + 10 });
	};
	if (!own) return null;
	const colours = own.colours;
	const custom = colours.mode === "custom";
	const stops = colours.stops;
	const present = mmPaletteNames();
	const effective: CoverSource = colours.source !== "cover" && present.includes(colours.source) ? colours.source : "cover";
	const ext = effective === "cover" ? null : mmPalette(effective);
	// @why - a short move is still a click, so the picker opens; past that the swatch is being reordered
	const grab = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
		if (e.button !== 0) return;
		const el = e.currentTarget;
		const startX = e.clientX;
		const startY = e.clientY;
		let moved = false;
		let done = false;
		let to = i;
		let mark = i;
		let after = false;
		el.setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
			const buttons = swatches.current?.querySelectorAll<HTMLElement>(".vivy-swatch:not(.add)");
			const slot = dropAt(ev.clientX, ev.clientY, buttons ? Array.from(buttons, b => b.getBoundingClientRect()) : [], i);
			if (!moved) {
				moved = true;
				setEditing(null);
			} else if (slot.to === to && slot.mark === mark && slot.after === after) return;
			to = slot.to;
			mark = slot.mark;
			after = slot.after;
			setDrag({ from: i, to, mark, after });
		};
		const end = (commit: boolean) => {
			if (done) return;
			done = true;
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerup", up);
			el.removeEventListener("pointercancel", cancel);
			el.removeEventListener("lostpointercapture", lost);
			skipClick.current = true;
			requestAnimationFrame(() => { skipClick.current = false; });
			if (moved) {
				if (commit && to !== i) set({ stops: reorderStops(stops, i, to) });
				setDrag(null);
			} else if (commit) open(i, el);
		};
		const up = () => end(true);
		const cancel = () => end(false);
		// @why - a release also loses capture; ignore a loss that arrives while the button is still held, or a press would count as a drop
		const lost = (ev: PointerEvent) => {
			if (ev.buttons !== 0) return;
			end(true);
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", cancel);
		el.addEventListener("lostpointercapture", lost);
	};
	return (
		<>
			<div className="vivy-seg">
				{MODES.map(m => (
					<button
						key={m}
						className={colours.mode === m ? "on" : ""}
						onMouseEnter={e => explain(t(`mode.${m}.hint`), e.currentTarget)}
						onMouseLeave={unexplain}
						onClick={() => (setEditing(null), setDrag(null), set({ mode: m }))}>
						{t(`mode.${m}`)}
					</button>
				))}
			</div>
			{!custom && present.length ? (
				<>
					<div className="vivy-seg wrap">
						<button
							className={effective === "cover" ? "on" : ""}
							onMouseEnter={e => explain(t("colour.source.cover.hint"), e.currentTarget)}
							onMouseLeave={unexplain}
							onClick={() => set({ source: "cover" })}
						>
							{t("mode.cover")}
						</button>
						{present.map(name => (
							<button
								key={name}
								className={effective === name ? "on" : ""}
								onMouseEnter={e => explain(t("colour.source.hint"), e.currentTarget)}
								onMouseLeave={unexplain}
								onClick={() => set({ source: name })}
							>
								{t(`colour.source.${name}`)}
							</button>
						))}
					</div>
					{ext ? (
						<div className="vivy-swatches">
							<div
								className="vivy-ramp"
								style={{ background: ext.length < 2 ? rgbToHex(ext[0]) : `linear-gradient(90deg, ${ext.map(rgbToHex).join(", ")})` }}
							/>
						</div>
					) : null}
				</>
			) : null}
			{custom ? (
				<div className={`vivy-swatches${drag ? " dragging" : ""}`} ref={swatches}>
					{stops.map((hex, i) => (
						<button
							key={i}
							className={`vivy-swatch${editing?.i === i ? " on" : ""}${drag?.from === i ? " dragging" : ""}${drag && drag.to !== drag.from && drag.mark === i ? (drag.after ? " drop-after" : " drop-before") : ""}`}
							style={{ background: hex }}
							title={t("colour.change")}
							aria-label={t("colour.n", { n: i + 1, hex })}
							onPointerDown={grab(i)}
							onClick={e => {
								if (skipClick.current) return;
								open(i, e.currentTarget);
							}}
						/>
					))}
					<button
						className="vivy-swatch add"
						title={t("colour.add")}
						aria-label={t("colour.add")}
						onClick={e => {
							set({ stops: [...stops, stops[stops.length - 1]] });
							open(stops.length, e.currentTarget);
						}}
					>
						+
					</button>
					<div className="vivy-ramp" style={{ background: stops.length < 2 ? stops[0] : `linear-gradient(90deg, ${stops.join(", ")})` }} />
				</div>
			) : null}
			<div className="vivy-tune-sub">{t("colour.follows")}</div>
			<div className="vivy-seg">
				{own.gradients.map(([f, name, what]) => (
					<button
						key={f}
						className={colours.follows === f ? "on" : ""}
						onMouseEnter={e => explain(tr(`${presetId}.follows.${f}.hint`, what), e.currentTarget)}
						onMouseLeave={unexplain}
						onFocus={e => explain(tr(`${presetId}.follows.${f}.hint`, what), e.currentTarget)}
						onBlur={unexplain}
						onClick={() => set({ follows: f })}
					>
						{tr(`${presetId}.follows.${f}`, name)}
					</button>
				))}
			</div>
			<div className="vivy-tune-group-body">
				<RangeControl
					label={t("colour.harmony")}
					value={colours.harmony}
					min={0}
					max={1}
					step={0.01}
					coarse={1 / 40}
					def={1}
					display={colours.harmony.toFixed(2)}
					span={2}
					onChange={n => set({ harmony: n })}
					onEnter={row => explain(t("colour.harmony.hint"), row)}
					onLeave={unexplain}
				/>
			</div>
			{editing && custom && stops[editing.i] && panel.current?.offsetParent
				? createPortal(
					<Picker
						key={editing.i}
						hex={stops[editing.i]}
						top={editing.top}
						right={editing.right}
						onChange={hex => set({ stops: stops.map((s, i) => (i === editing.i ? hex : s)) })}
						onRemove={stops.length > 2 ? () => (setEditing(null), set({ stops: stops.filter((_, i) => i !== editing.i) })) : null}
						onClose={() => setEditing(null)}
					/>,
					panel.current.offsetParent
				)
				: null}
		</>
	);
}

type Explain = { explain: (text: string, row: HTMLElement) => void; unexplain: () => void };

// Brightness, contrast, saturation and transparency, for every preset; the frame rate is added by the panel.
export function PictureSection({ explain, unexplain }: Explain) {
	const [, redraw] = useState(0);
	const refresh = () => redraw(n => n + 1);
	const labels = PICTURE_KNOBS.map(key => t(`picture.${key}`));
	const spans = columnSpans(labels.map(labelIsWide));
	return (
		<>
			<div className="vivy-tune-group-body">
				{PICTURE_KNOBS.map((key, i) => {
					const value = currentPicture()[key];
					const [min, max] = PICTURE_RANGE[key];
					return (
						<RangeControl
							key={key}
							label={labels[i]}
							value={value}
							min={min}
							max={max}
							step={key === "scaleY" ? 0.05 : 0.01}
							coarse={(max - min) / 40}
							def={PICTURE_DEFAULTS[key]}
							display={value.toFixed(2)}
							span={(spans[i] as 1 | 2) ?? 1}
							onChange={n => (setPicture({ [key]: n }), refresh())}
							onEnter={row => explain(`${t(`picture.${key}.hint`)} ${t("picture.foot")}`, row)}
							onLeave={unexplain}
						/>
					);
				})}
			</div>
			<div className="vivy-seg">
				<button disabled={isDefaultPicture()} onClick={() => (setPicture(PICTURE_DEFAULTS), refresh())}>
					{t("picture.reset")}
				</button>
			</div>
		</>
	);
}

// vivy behind Spicy Lyrics: which preset, or none, and how dark.
export function LyricsSection({ explain, unexplain }: Explain) {
	const [, redraw] = useState(0);
	const refresh = () => redraw(n => n + 1);
	const lyrics = behindLyrics();
	return (
		<>
			<div className="vivy-tune-note">{t("lyrics.note")}</div>
			<div className="vivy-tune-sub">{t("lyrics.title")}</div>
			<div className="vivy-seg">
				{[null, ...PRESETS].map(p => (
					<button
						key={p?.id ?? "off"}
						className={(p ? lyrics.on && lyrics.preset === p.id : !lyrics.on) ? "on" : ""}
						onClick={() => (setBehindLyrics(p ? { on: true, preset: p.id } : { on: false }), refresh())}
					>
						{p?.name ?? t("lyrics.off")}
					</button>
				))}
			</div>
			<div className="vivy-tune-group-body">
				<RangeControl
					label={t("lyrics.dim")}
					value={lyrics.dim}
					min={0}
					max={0.9}
					step={0.01}
					coarse={0.9 / 40}
					def={BEHIND_LYRICS_DEFAULTS.dim}
					display={lyrics.dim.toFixed(2)}
					span={2}
					onChange={n => (setBehindLyrics({ dim: n }), refresh())}
					onEnter={row => explain(t("lyrics.dim.hint"), row)}
					onLeave={unexplain}
				/>
			</div>
		</>
	);
}
