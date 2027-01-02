import config from "~/resources/config.json";
import MathUtils from "~/lib/math/MathUtils";
import type {LineData} from "~/lib/scenery/train";
import type {BridgeSegment} from "../../../mapmoor/bridges";

// The landmarks beside the line of the scenery train (#1356): where they are, what of the map gives way to them, and the decks of those
// that are bridges. Made by tools/train/landmarks.py, which says what the numbers are. Here are no pictures: three/lineLandmarks.ts draws
// them. Meters are north (x) and east (z) of the landmark's origin; the map has Mercator meters

export interface LineLandmark {
	name: string;
	lat: number;
	lon: number;
	/** Meters from its origin to its farthest corner */
	reach: number;
	/** Meters from the camera within which it is seen, and within which its thin parts are */
	within: number;
	near: number;
	/** One does not walk through it */
	solid?: boolean;
	/** Rings around it, x and z of each corner, a yard in it as well: what of the map is inside gives way. None: a circle of its reach */
	outline?: number[][];
	/** Degrees: faces that meet at less are one bend */
	smooth?: number;
	/** OSM ids of what its decks take the place of */
	ways?: number[];
	/** Where it stands on the ground: x, z */
	anchors?: number[][];
	/**
	 * Of each: half a width, lanes one way and the other, meters of sidewalk on each side, then x, z and height over the land of each bend.
	 * Without lanes it is for people
	 */
	decks?: number[][];
	/** Of a deck that changes its width, by its number: half a width at each bend */
	widths?: Record<string, number[]>;
	/** x, z and meters around of its towers, which the map has as buildings: those give way */
	stands?: number[][];
	/** OSM ids of paths that come down from its decks by themselves, `apart` of the rules of bridges */
	apart?: number[];
	/** The ways give way only as far as the decks go, see `isPastDecks` */
	trim?: boolean;
}

/** What a group of a landmark is drawn with. `tinted`: its runs have colors, over the picture */
export type LandmarkMaterial = Omit<LineData['materials'][number], 'key'> & {tinted?: boolean; roughness?: number};

const index: {
	landmarks: LineLandmark[]; materials: Record<string, LandmarkMaterial>;
} = require('../../resources/landmarks/index.json');

/** Numbers of a deck before its bends */
const Head = 4;
/** x, z and height of a bend are kept in so many parts of a meter, each less the one of the bend before */
const Units = [20, 20, 50];

function unpackDeck(packed: number[]): number[] {
	const deck = [...packed];

	for (let i = Head; i < deck.length; i++) {
		deck[i] += i < Head + 3 ? 0 : deck[i - 3];
	}

	return deck.map((v, i) => i < Head ? v : v / Units[(i - Head) % 3]);
}

export const LineLandmarks = index.landmarks.map(landmark => landmark.decks ? {...landmark, decks: landmark.decks.map(unpackDeck)} : landmark);
export const LandmarkMaterials = index.materials;

/** Names of those whose shapes are there. The decks of the others are drawn as any bridge */
export const Dressed: Set<string> = new Set();

/** `landmarks.on` of config.json, `?landmarks=0` in the address */
export function hasLineLandmarks(search: string): boolean {
	const asked = new URLSearchParams(search).get('landmarks');

	return asked === null ? config.landmarks.on : asked !== '0';
}

const Ways = LineLandmarks.flatMap(({ways = []}) => ways);

/** The ways of the map that give way, for the rules of its bridges */
export const getOwnWays = (search: string): number[] => hasLineLandmarks(search) ? Ways : [];

const Apart = LineLandmarks.flatMap(({apart = []}) => apart);

/** The paths of the map that come down from landmarks, for the same rules */
export const getApartWays = (search: string): number[] => hasLineLandmarks(search) ? Apart : [];

interface Place {x: number; z: number; scale: number}

const Places: Map<LineLandmark, Place> = new Map();

/** The origin of a landmark on the map, and how many map units a meter is there */
export function getPlace(landmark: LineLandmark): Place {
	if (!Places.has(landmark)) {
		const {x, y} = MathUtils.degrees2meters(landmark.lat, landmark.lon);

		Places.set(landmark, {x, z: y, scale: MathUtils.getMercatorScaleFactor(landmark.lat)});
	}

	return Places.get(landmark);
}

/** Height of the land there, in map units; null where it is not known yet */
export type GetGround = (x: number, z: number) => number | null;

/** The bends of a deck: x, z and height over the land */
export const getBends = (deck: number[]): number[][] =>
	Array.from({length: (deck.length - Head) / 3}, (_, i) => deck.slice(Head + i * 3, Head + i * 3 + 3));

const getCorners = (ring: number[]): number[][] => Array.from({length: ring.length / 2}, (_, i) => [ring[i * 2], ring[i * 2 + 1]]);

/** Half the width of a deck at each bend */
const getHalves = ({decks, widths}: LineLandmark, i: number): number[] => widths?.[i] ?? getBends(decks[i]).map(() => decks[i][0]);

/** Places around a landmark that stands on one spot, as shares of its reach */
const Around = [[0, 0], ...Array.from({length: 8}, (_, k) => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)])];

/** Meters a deck is over the land below it, at least, where the reference has it over flat land */
const Over = 0.3;
/** Rise per meter of a ramp to where the land takes it up */
const Climb = 0.25;
/** Meters beside a deck that go up with it */
const Beside = 2;

/** One stretch of a deck that the land takes up: from a to b in plan, half as wide, and how far up at both */
interface Lift {ax: number; az: number; bx: number; bz: number; half: number; a: number; b: number}

/**
 * Where a hill that the reference does not have stands higher than a deck, the deck goes over it as the road of the map does
 * @param base height of the land the bridge was drawn on, meters
 */
function getLifts(deck: number[], base: (x: number, z: number) => number, getHeight: (x: number, z: number) => number): Lift[] {
	const bends = getBends(deck);
	const ups = bends.map(([x, z, y], i) => {
		const [[ax, az], [bx, bz]] = [bends[Math.max(0, i - 1)], bends[Math.min(bends.length - 1, i + 1)]];
		const length = Math.hypot(bx - ax, bz - az);
		// its ends lie on the ground as they are, whatever is beside them
		const sides = y > 1 ? [-1, 0, 1] : [0];
		const top = Math.max(...sides.map(side => getHeight(x - (bz - az) / length * deck[0] * side, z + (bx - ax) / length * deck[0] * side)));

		return Math.max(0, top + Math.min(Over, y) - y - base(x, z));
	});
	const climb = (i: number, from: number): void => {
		ups[i] = Math.max(ups[i], ups[from] - Climb * Math.hypot(bends[i][0] - bends[from][0], bends[i][1] - bends[from][1]));
	};

	for (let i = 1; i < ups.length; i++) {
		climb(i, i - 1);
	}

	for (let i = ups.length - 2; i >= 0; i--) {
		climb(i, i + 1);
	}

	return bends.slice(1).map(([bx, bz], i) => ({ax: bends[i][0], az: bends[i][1], bx, bz, half: deck[0], a: ups[i], b: ups[i + 1]}));
}

/** Meters: the squares the stretches are found by, for a bridge has tens of thousands of corners */
const Cell = 16;

/** Answers how far up the deck nearest to a place is taken. Null where none is */
function createLift(lifts: Lift[]): ((x: number, z: number) => number) | null {
	if (!lifts.some(({a, b}) => a || b)) {
		return null;
	}

	const cells = new Map<number, Lift[]>();
	const getCell = (x: number, z: number): number => x * 0x10000 + z;

	for (const lift of lifts) {
		const reach = lift.half + Beside;
		const [x0, x1, z0, z1] = [
			Math.min(lift.ax, lift.bx) - reach, Math.max(lift.ax, lift.bx) + reach, Math.min(lift.az, lift.bz) - reach, Math.max(lift.az, lift.bz) + reach
		].map(v => Math.floor(v / Cell));

		for (let x = x0; x <= x1; x++) {
			for (let z = z0; z <= z1; z++) {
				const key = getCell(x, z);

				cells.set(key, cells.get(key) ?? []);
				cells.get(key).push(lift);
			}
		}
	}

	return (x, z): number => {
		let nearest = Infinity;
		let up = 0;

		for (const {ax, az, bx, bz, half, a, b} of cells.get(getCell(Math.floor(x / Cell), Math.floor(z / Cell))) ?? []) {
			const [dx, dz] = [bx - ax, bz - az];
			const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
			const away = Math.hypot(x - ax - dx * t, z - az - dz * t) - half;

			if (away < Beside && away < nearest) {
				nearest = away;
				up = a + (b - a) * t;
			}
		}

		return up;
	};
}

export interface Land {
	/** Height of the land there, meters */
	at: (x: number, z: number) => number;
	/** Changes when the land below the landmark does */
	key: number;
}

/**
 * How high the land is that a landmark stands on, in meters, anywhere in it. The reference has flat land: a bridge is lifted as its feet
 * are, the nearer the more, and over the hills in its way; what stands on one spot is lifted as a whole, out of the highest ground below
 * it. Null: not known yet
 */
export function createLand(landmark: LineLandmark, getGround: GetGround): Land | null {
	const {x: atX, z: atZ, scale} = getPlace(landmark);
	const places = landmark.anchors?.length ? landmark.anchors :
		landmark.outline ? getCorners(landmark.outline[0]) : Around.map(([x, z]) => [x * landmark.reach, z * landmark.reach]);
	let isKnown = true;
	let key = 0;
	const getHeight = (x: number, z: number): number => {
		const height = getGround(atX + x * scale, atZ + z * scale);

		isKnown &&= height !== null;
		// to the centimeter
		key = (key * 31 + Math.round(height / scale * 100)) % 1e9;

		return height;
	};
	const heights = places.map(([x, z]) => getHeight(x, z));

	if (!isKnown) {
		return null;
	}

	if (!landmark.anchors?.length) {
		const top = Math.max(...heights) / scale;

		return {at: () => top, key};
	}

	const base = (x: number, z: number): number => {
		let [sum, weights] = [0, 0];

		for (let i = 0; i < places.length; i++) {
			const weight = 1 / ((x - places[i][0]) ** 2 + (z - places[i][1]) ** 2 + 0.01);

			sum += heights[i] * weight;
			weights += weight;
		}

		return sum / weights / scale;
	};
	const lift = createLift((landmark.decks ?? []).flatMap(deck => getLifts(deck, base, (x, z) => getHeight(x, z) / scale)));

	return isKnown ? {at: lift ? (x, z): number => base(x, z) + lift(x, z) : base, key} : null;
}

export type GetPaint = (lanesForward: number, lanesBackward: number, walk: number) => BridgeSegment['paint'];

/**
 * The decks of a landmark as mapmoor has those of the map, in map units. Empty while its land is not known
 * @param footFlags the marks of a deck for people
 */
export function getOwnDecks(landmark: LineLandmark, getGround: GetGround, getPaint: GetPaint, footFlags: number = 0): BridgeSegment[] {
	const land = landmark.decks && createLand(landmark, getGround);

	if (!land) {
		return [];
	}

	const {x: atX, z: atZ, scale} = getPlace(landmark);

	return landmark.decks.flatMap((deck, number) => {
		const [, lanesForward, lanesBackward, walk] = deck;
		const halves = getHalves(landmark, number).map(half => (half - walk) * scale);
		const isFoot = !lanesForward && !lanesBackward;
		const paint = isFoot ? null : getPaint(lanesForward, lanesBackward, walk * scale);
		const bends = getBends(deck);
		/** Across the deck at a bend, as long as it has to be there */
		const across = bends.map((_, i): [number, number] => {
			const ways = [[i - 1, i], [i, i + 1]].filter(([a, b]) => bends[a] && bends[b]).map(([a, b]) => {
				const [dx, dz] = [bends[b][0] - bends[a][0], bends[b][1] - bends[a][1]];
				const length = Math.hypot(dx, dz);

				return [-dz / length, dx / length];
			});
			const [ax, az] = ways[0];
			const [bx, bz] = ways[ways.length - 1];
			const share = halves[i] / Math.max(0.5, 1 + ax * bx + az * bz);

			return [(ax + bx) * share, (az + bz) * share];
		});
		const points = bends.map(([x, z, y]) => {
			const [mapX, mapZ] = [atX + x * scale, atZ + z * scale];

			return {x: mapX, z: mapZ, y: (y + land.at(x, z)) * scale, rise: y * scale, ground: getGround(mapX, mapZ) ?? land.at(x, z) * scale};
		});

		return points.slice(1).map((b, i): BridgeSegment => {
			const a = points[i];

			return {
				ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, half: (halves[i] + halves[i + 1]) / 2, riseA: a.rise, riseB: b.rise, groundA: a.ground, groundB: b.ground,
				flags: isFoot ? footFlags : 0, square: true, paint, sideA: across[i], sideB: across[i + 1]
			};
		});
	});
}

/** Meters that the middle of a lane stays away from the edge of a deck, at least */
const Inside = 1.8;
/** Meters from a deck to what belongs on it, at most: the map has some ramps a little beside where they are drawn */
const Stray = 3;

/**
 * Where a road of the map that gives way runs on the decks: the place itself when that is well on one, else the nearest that is.
 * It goes by the place only, so that two ways, and two tiles, that meet there still do
 */
export function moveOntoDeck(x: number, z: number): [number, number] {
	let nearest = Stray;
	let found: [number, number] = [x, z];

	for (const landmark of LineLandmarks) {
		const {x: atX, z: atZ, scale} = getPlace(landmark);
		const [px, pz] = [(x - atX) / scale, (z - atZ) / scale];

		if (!landmark.decks || Math.hypot(px, pz) > landmark.reach + Stray) {
			continue;
		}

		for (const [number, deck] of landmark.decks.entries()) {
			if (!deck[1] && !deck[2]) {
				continue;
			}

			const halves = getHalves(landmark, number);
			const bends = getBends(deck);

			for (let i = 1; i < bends.length; i++) {
				const [[ax, az], [bx, bz]] = [bends[i - 1], bends[i]];
				const [dx, dz] = [bx - ax, bz - az];
				const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
				const [ox, oz] = [px - ax - dx * t, pz - az - dz * t];
				const away = Math.hypot(ox, oz);
				const free = Math.max(0, halves[i - 1] + (halves[i] - halves[i - 1]) * t - deck[3] - Inside);

				if (away <= free) {
					return [x, z];
				}

				if (away - free < nearest) {
					nearest = away - free;
					found = [atX + (ax + dx * t + ox * free / away) * scale, atZ + (az + dz * t + oz * free / away) * scale];
				}
			}
		}
	}

	return found;
}

/** Meters beyond the end of a deck where it is over */
const PastEnd = 1;
/** Meters beside all decks where the way is none of theirs any more: the map has some up to 9 m beside where they are drawn */
const OffDecks = 12;

/** Is the place, in map units, beyond the ends of all decks of the landmark this way of the map gives way to: there the map has it again */
export function isPastDecks(way: number, x: number, z: number): boolean {
	const landmark = LineLandmarks.find(({trim, ways}) => trim && ways.includes(way));

	if (!landmark) {
		return false;
	}

	const {x: atX, z: atZ, scale} = getPlace(landmark);
	const [px, pz] = [(x - atX) / scale, (z - atZ) / scale];
	let nearest = OffDecks;
	let isPast = true;

	for (const deck of landmark.decks) {
		const bends = getBends(deck);

		for (let i = 1; i < bends.length; i++) {
			const [[ax, az], [bx, bz]] = [bends[i - 1], bends[i]];
			const [dx, dz] = [bx - ax, bz - az];
			const length = Math.hypot(dx, dz);
			const along = ((px - ax) * dx + (pz - az) * dz) / length;
			const on = Math.min(length, Math.max(0, along));
			const away = Math.max(0, Math.hypot(px - ax - dx * on / length, pz - az - dz * on / length) - deck[0]);

			if (away < nearest || away === nearest && isPast) {
				nearest = away;
				isPast = i === 1 && along < -PastEnd || i === bends.length - 1 && along > length + PastEnd;
			}
		}
	}

	return isPast;
}

/** Meters around what stands on one spot where the map's own buildings and plants give way */
const Clear = 2;

/** Is it inside the rings: once over an edge more than out again */
function isInside(rings: number[][], x: number, z: number): boolean {
	let isIn = false;

	for (const ring of rings) {
		for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
			if (ring[i + 1] > z !== ring[j + 1] > z && x < (ring[j] - ring[i]) * (z - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) {
				isIn = !isIn;
			}
		}
	}

	return isIn;
}

/** Is this place, in map units, where a landmark that is no bridge stands, or the tower of a bridge */
export const isOnLineLandmark = (x: number, z: number): boolean => LineLandmarks.some(landmark => {
	const {x: atX, z: atZ, scale} = getPlace(landmark);

	return !landmark.decks && Math.hypot(x - atX, z - atZ) < (landmark.reach + Clear) * scale &&
		(!landmark.outline || isInside(landmark.outline, (x - atX) / scale, (z - atZ) / scale)) ||
		!!landmark.stands?.some(([px, pz, around]) => Math.hypot(x - atX - px * scale, z - atZ - pz * scale) < around * scale);
});

/** A building of the map is looked at in so many places each way, and gives way where a landmark has more than this share of them */
const Looks = 12;
const Most = 0.5;

/** Does a landmark stand in the place of this building of the map (its outline in map units)? One that only touches it stays */
export function isBelowLineLandmark(ring: [number, number][]): boolean {
	const [x0, x1, z0, z1] = [
		Math.min(...ring.map(([x]) => x)), Math.max(...ring.map(([x]) => x)), Math.min(...ring.map(([, z]) => z)), Math.max(...ring.map(([, z]) => z))
	];
	const isNear = LineLandmarks.some(landmark => {
		const {x, z, scale} = getPlace(landmark);

		return landmark.outline && Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) < landmark.reach * scale;
	});

	if (!isNear) {
		return false;
	}

	const own = [ring.flat()];
	let [all, covered] = [0, 0];

	for (let i = 0; i < Looks * Looks; i++) {
		const [x, z] = [x0 + (x1 - x0) * (i % Looks + 0.5) / Looks, z0 + (z1 - z0) * (Math.floor(i / Looks) + 0.5) / Looks];

		if (isInside(own, x, z)) {
			all++;
			covered += isOnLineLandmark(x, z) ? 1 : 0;
		}
	}

	return covered > all * Most;
}

export interface LandmarkShapes {
	/** Meters: x, y over the land, z of each corner, three to a triangle */
	position: Float32Array;
	/** One after the other. `far`: how many corners of it are seen from afar, `only` of them not from nearby. `runs`: [color, corners] */
	groups: {key: string; far: number; only: number; runs: [string, number][]; first: number; count: number}[];
}

/** Reads <name>.bin.gz, unpacked */
export function readShapes(data: ArrayBuffer): LandmarkShapes {
	const length = new DataView(data).getUint32(0, true);
	const {vertices, groups} = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
	const numbers = new Int32Array(data, 4 + length, vertices * 3);
	const position = new Float32Array(vertices * 3);

	for (let axis = 0; axis < 3; axis++) {
		for (let i = 0, sum = 0; i < vertices; i++) {
			sum += numbers[axis * vertices + i];
			position[i * 3 + axis] = sum / 100;
		}
	}

	let first = 0;

	return {position, groups: groups.map(([key, far, runs, only = 0]: [string, number, [string, number][], number?]) => {
		const count = runs.reduce((sum, [, corners]) => sum + corners, 0);

		first += count;

		return {key, far, only, runs, first: first - count, count};
	})};
}
