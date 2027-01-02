import * as config from "~/resources/config.json";

// Which sea there is (#1293): the one that really is there now (world/weather/seaReport.ts), and as long as nothing is known of that
// one of src/resources/config.json: `sea` has the numbers of a few, `state` names the one of the game.
// Winds and swell as a weather report has them: m/s, km, meters, seconds, and the degrees they come from

export interface SeaSettings {
	on: boolean;
	/** Ask for the wind and the waves of today. Not for a game that earns money: docs/weather.md */
	live: boolean;
	state: string;
	/** Meters: no sea is higher than this (its highest third), or nobody could go into it */
	most: number;
	states: Record<string, PartmoorSeaState>;
	surf: SurfSettings;
}

/** The waves that come ashore (#1400), see three/surf.ts */
export interface SurfSettings {
	on: boolean;
	/** On phones too. Not before it was measured on real ones; `?surf=phone` tries it */
	phone: boolean;
	/** Meters from the land and meters of water there, in pairs */
	bed: number[][];
	/** Meters to a quay, a breakwater or a river from which there is no surf, and from which there is all of it */
	calm: [number, number];
	/** Meters behind the water's edge and above the sea, in pairs: where the land is flatter waves run up as if it was not */
	rise: number[][];
	/** Meters behind the water's edge no wave gets past */
	runUp: number;
	/** What partmoor's `createSurf` is told */
	look: PartmoorSurfLook;
	/** Which waves are heard: the least loud, 0 to 1, seconds from one to the next, and meters at which one counts half */
	sound: {least: number; gap: number; near: number};
}

export const SeaConfig = (config as unknown as {sea: SeaSettings}).sea;

interface SeaChoice {
	state: PartmoorSeaState;
	/** `state` only until there is a report of the real one */
	isLive: boolean;
	/** The waves a phone has */
	isLight: boolean;
}

/**
 * `?sea=calm` and `?sea=big` ask for another sea, which then stays, `?sea=off` for a flat one, `?sea=big,light` for the waves a phone has.
 * Null: flat
 * @param isDriven a script has the browser. What it measures and takes pictures of must be the same every day: it gets the real sea
 * only with `?sea=live`
 */
export function chooseSea(search: string, {on, live, state, states, most}: SeaSettings, isDriven: boolean = false): SeaChoice | null {
	const asked = new URLSearchParams(search).get('sea')?.split(',') ?? [];

	if (!on || asked.includes('off')) {
		return null;
	}

	const named = asked.find(name => name in states);

	return {
		state: {...states[named ?? state], most}, isLive: live && !named && (!isDriven || asked.includes('live')), isLight: asked.includes('light')
	};
}

/** `?surf=phone`: the surf of a phone, also on a computer, to see what it costs there */
export const asksForSurf = (search: string): boolean => new URLSearchParams(search).get('surf') === 'phone';

/** Whether waves come ashore on a device that could draw them (#1400). `?surf=off` leaves them out */
export function isSurfWanted(search: string, settings: SeaSettings, isPhone: boolean, isDriven: boolean = false): boolean {
	const sea = chooseSea(search, settings, isDriven);

	return settings.surf.on && sea !== null && new URLSearchParams(search).get('surf') !== 'off' &&
		(asksForSurf(search) || !sea.isLight && (!isPhone || settings.surf.phone));
}
