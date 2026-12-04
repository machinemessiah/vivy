// Live numbers that are not a preset's own knobs. The Parameters tab turns them while the picture plays.
// Stored apart from vivy:tune, so resetting a preset leaves an experiment here alone.

export type LiveParam = {
	key: string;
	group: string;
	label: string;
	hint: string;
	def: number;
	min: number;
	max: number;
	step: number;
	// set on a number that only one preset reads; absent means every preset
	preset?: string;
};

const STORE = "vivy:parameters";
const list: LiveParam[] = [];
const values: Record<string, number> = {};
let version = 0;

const load = (): Record<string, number> => {
	try {
		if (typeof localStorage === "undefined") return {};
		const raw = JSON.parse(localStorage.getItem(STORE) ?? "{}");
		return raw && typeof raw === "object" ? raw : {};
	} catch {
		return {};
	}
};
const saved = load();

const save = () => {
	const moved: Record<string, number> = {};
	for (const p of list) if (values[p.key] !== p.def) moved[p.key] = values[p.key];
	try {
		localStorage.setItem(STORE, JSON.stringify(moved));
	} catch {
		// storage denied: the slider still works until the page closes
	}
};

// @what - register one slider and return the live value
// @why - the picture reads it every frame, so a drag shows up on the next draw
export function defineParam(spec: LiveParam): () => number {
	const raw = saved[spec.key];
	values[spec.key] = typeof raw === "number" && raw >= spec.min && raw <= spec.max ? raw : spec.def;
	list.push(spec);
	return () => values[spec.key];
}

export const paramVersion = () => version;
export const paramValue = (key: string) => values[key];
export const paramList = () => list;

// moments for every preset, then the ones that belong to the preset on screen
export const paramsFor = (presetId: string) => list.filter(p => !p.preset || p.preset === presetId);

export function setParam(key: string, value: number) {
	const spec = list.find(p => p.key === key);
	if (!spec || !Number.isFinite(value)) return;
	values[key] = Math.min(spec.max, Math.max(spec.min, value));
	version++;
	save();
}

export function resetParams() {
	for (const p of list) values[p.key] = p.def;
	version++;
	save();
}
