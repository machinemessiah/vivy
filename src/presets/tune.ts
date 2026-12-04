// ---- live knobs -----------------------------------------------------------------------------------------
// A preset's numbers, turned while the music plays (T in the client opens the panel); the value that looks right is pasted back as the new default.
// Declared once at module scope: const K = tune("ridge", { HORIZON: [0.3, 0.1, 0.5, "horizon height", "view"], ... });
// `K` is the live value object. A moved value is kept across restarts only while the code's default is the one it was moved from.
export type KnobSpec = readonly [def: number, min: number, max: number, label: string, group?: string, step?: number];
// `basic`: a group that contains one starts open; a group with none starts closed
export type Knob = { key: string; def: number; min: number; max: number; label: string; group: string; hint: string; basic: boolean; step?: number };
// hides: knobs removed while the switch is on. shows: knobs removed until the switch is on.
export type Feature = { name: string; on: boolean; hides?: string[]; shows?: string[] };
export type Tuning = { knobs: Knob[]; values: Record<string, number>; features: Feature[] };

const STORE = "vivy:tune:";
const FEATURE_STORE = "vivy:features:";
const tunings = new Map<string, Tuning>();
// the code default of each switch, taken before a saved choice replaces `on`
const featureDefs = new WeakMap<Feature, boolean>();
// bumped on every change, so a preset that caches what a knob shaped (a row, a table) knows to redo it
let version = 0;
export const tuneVersion = () => version;
// something else a preset caches from changed (the colours)
export const bumpTune = () => void version++;

const load = (preset: string): Record<string, [number, number]> => {
	try {
		return JSON.parse(localStorage.getItem(STORE + preset) ?? "{}") ?? {};
	} catch {
		return {};
	}
};
const save = (preset: string) => {
	const t = tunings.get(preset);
	if (!t) return;
	const moved: Record<string, [number, number]> = {};
	for (const k of t.knobs) if (t.values[k.key] !== k.def) moved[k.key] = [t.values[k.key], k.def];
	try {
		localStorage.setItem(STORE + preset, JSON.stringify(moved));
	} catch {
		// storage denied: the knob still works, it is just forgotten on restart
	}
};

// `hints`: what each knob does, in words for the person moving it - shown next to the panel on hover
export function tune<T extends Record<string, KnobSpec>>(
	preset: string,
	spec: T,
	hints: { [K in keyof T]?: string } = {},
	basic?: (keyof T & string)[]
): { [K in keyof T]: number } {
	const saved = load(preset);
	const values: Record<string, number> = {};
	const knobs: Knob[] = [];
	let group = "";
	let stale = false;
	for (const key of Object.keys(spec)) {
		const [def, min, max, label, g, step] = spec[key];
		group = g ?? group;
		const s = saved[key];
		const kept = Array.isArray(s) && s[1] === def && Number.isFinite(s[0]);
		// moved from a default the code no longer has: forgotten, or it returns when the default does
		if (s !== undefined && !kept) stale = true;
		values[key] = kept ? Math.min(max, Math.max(min, s[0])) : def;
		knobs.push({ key, def, min, max, label, group, hint: hints[key] ?? "", basic: !basic || basic.includes(key), step: step ?? undefined });
	}
	tunings.set(preset, { knobs, values, features: tunings.get(preset)?.features ?? [] });
	// a knob the code no longer has is dropped from storage
	if (stale || Object.keys(saved).some(key => !(key in spec))) save(preset);
	return values as { [K in keyof T]: number };
}

const loadFeatures = (preset: string): Record<string, [boolean, boolean]> => {
	try {
		return JSON.parse(localStorage.getItem(FEATURE_STORE + preset) ?? "{}") ?? {};
	} catch {
		return {};
	}
};
// @what - remember switches that differ from the code default
// @why - the same rule as a knob: a renamed effect, or one whose default changed, is dropped
const saveFeatures = (preset: string) => {
	const t = tunings.get(preset);
	if (!t) return;
	const moved: Record<string, [boolean, boolean]> = {};
	for (const f of t.features) {
		const def = featureDefs.get(f);
		if (def === undefined || f.on === def) continue;
		moved[f.name] = [f.on, def];
	}
	try {
		localStorage.setItem(FEATURE_STORE + preset, JSON.stringify(moved));
	} catch {
		// storage denied: the switch still works, it is just forgotten on restart
	}
};

// on/off switches a preset already has (its number keys) shown in the panel too.
// A saved choice is kept only while the code's default is the one it was moved from.
export function tuneFeatures(preset: string, features: Feature[]) {
	const saved = loadFeatures(preset);
	const names = new Set<string>();
	let stale = false;
	for (const f of features) {
		const def = f.on;
		featureDefs.set(f, def);
		names.add(f.name);
		const s = saved[f.name];
		const kept = Array.isArray(s) && s[1] === def && typeof s[0] === "boolean";
		// moved from a default the code no longer has: forgotten, or it returns when the default does
		if (s !== undefined && !kept) stale = true;
		if (kept) f.on = s[0];
	}
	const t = tunings.get(preset) ?? { knobs: [], values: {}, features: [] };
	t.features = features;
	tunings.set(preset, t);
	if (stale || Object.keys(saved).some(name => !names.has(name))) saveFeatures(preset);
}

export function toggleFeature(preset: string, feature: Feature) {
	feature.on = !feature.on;
	saveFeatures(preset);
}

export const tuningOf = (preset: string) => tunings.get(preset);

export function setKnob(preset: string, key: string, value: number) {
	const t = tunings.get(preset);
	const k = t?.knobs.find(k => k.key === key);
	if (!t || !k || !Number.isFinite(value)) return;
	t.values[key] = Math.min(k.max, Math.max(k.min, value));
	version++;
	save(preset);
}

export function resetKnobs(preset: string) {
	const t = tunings.get(preset);
	if (!t) return;
	for (const k of t.knobs) t.values[k.key] = k.def;
	version++;
	save(preset);
}

// what was moved, as lines to paste back: "FOG_START = 2.4 (was 1.9)"
export function movedText(preset: string) {
	const t = tunings.get(preset);
	if (!t) return "";
	return t.knobs
		.filter(k => t.values[k.key] !== k.def)
		.map(k => `${preset} ${k.key} = ${+t.values[k.key].toPrecision(4)} (was ${k.def})`)
		.join("\n");
}
