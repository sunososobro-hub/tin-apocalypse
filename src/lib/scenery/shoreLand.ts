// The land where the waves come ashore (#1400): how high it is on both sides of the water's edge, around one place. The map knows only
// flat ground below the sea; here it goes down from the edge, by the way to the land. The ground is drawn by it (three/surfPlace.ts) and
// the surf runs over it (three/surf.ts). Map units (Mercator meters), x to the north and z to the east, on the corners of the finest
// squares of the ground, counted from Mercator 0

import {CellSize, LevelSquares} from "~/lib/earthworks/grid";
import getMapmoor from "~/lib/mapmoor";
import {getSeaDepth} from "~/lib/scenery/sea";

/** Of the finest squares of the ground */
export const ShoreCell = CellSize / LevelSquares[0];
/** Squares along one side */
export const ShoreSquares = 80;
const Corners = ShoreSquares + 1;
/** What is water is asked twice in a square each way: as fine as the map of the water of a tile */
const Fine = 2;
const FineSide = ShoreSquares * Fine;
const FineCell = ShoreCell / Fine;
const RowsAtOnce = 20;

export interface ShoreRules {
	/** Meters from the land and meters of water there, in pairs */
	bed: number[][];
	/** Meters to a quay, a breakwater, a harbour or a river from which there is no surf, and from which there is all of it */
	calm: [none: number, all: number];
	/**
	 * Meters behind the water's edge and meters above the sea, in pairs. Many shores of the map are flat: waves run up as if the land rose
	 * at least so, or they would flood it
	 */
	rise: number[][];
	/** Meters behind the water's edge no wave gets past */
	runUp: number;
}

export interface ShoreAround {
	/** True: the sea. False: land. Null: other water, or nobody knows. Both as the map draws them */
	isSea(x: number, z: number): boolean | null;
	/** Water below a wall */
	isBelowWall(x: number, z: number): boolean;
	/** Of the ground as it is drawn, map units */
	getLand(x: number, z: number): number;
	/** What stops the water: a road, a house, paving. Only asked on land near the sea */
	isHard(x: number, z: number): boolean;
	/** Walls that are only drawn: x, z, x, z of each */
	walls: number[][];
	/** Of the bottom of the sea where it is known, below 0; else null */
	getFloor(x: number, z: number): number | null;
	/** Map units in a meter */
	scale: number;
}

export interface ShoreLand {
	/** Number of the first corner. Both are even: the diagonals of the squares turn with them */
	x: number;
	z: number;
	/** x in rows. Ground as it is to be drawn, above the still sea */
	ground: Float32Array;
	/** What the waves run over instead: on flat land it is higher, and the water has to be drawn so much lower */
	beach: Float32Array;
	/** How far `ground` is below what is drawn without it */
	room: Float32Array;
	/** 0 to 1: how much surf there may be */
	share: Float32Array;
	/** Per half square, 1: nothing runs over it */
	hard: Uint8Array;
	/** There is a shore with surf */
	hasBeach: boolean;
}

/** So deep the surf leaves the water to the sea */
const Deep = -40;
/** Above the ground, map units */
const WallHeight = 3;
/** The flat ground below the sea lies so deep in the tiles, meters: `BedDepth` of mapmoor's coast */
const LeastDepth = 0.15;
const Unreached = 1e6;

const smoothstep = (a: number, b: number, x: number): number => {
	const t = Math.max(0, Math.min(1, (x - a) / (b - a)));

	return t * t * (3 - 2 * t);
};

/** Of every cell to the nearest one that `isTarget`, in cells (Felzenszwalb and Huttenlocher, row by row and then column by column) */
function* getDistances(isTarget: (i: number) => boolean, side: number): Generator<void, Float32Array> {
	const field = new Float32Array(side * side);
	const line = new Float64Array(side);
	const at = new Int32Array(side);
	const from = new Float64Array(side + 1);

	for (let i = 0; i < field.length; i++) {
		field[i] = isTarget(i) ? 0 : Unreached;
	}

	for (const [start, step] of [[1, side], [side, 1]]) {
		for (let n = 0; n < side; n++) {
			for (let i = 0; i < side; i++) {
				line[i] = field[n * start + i * step];
			}

			let last = 0;

			at[0] = 0;
			from[0] = -Infinity;
			from[1] = Infinity;

			for (let i = 1; i < side; i++) {
				let meet = 0;

				for (;;) {
					const j = at[last];

					meet = (line[i] + i * i - line[j] - j * j) / (2 * (i - j));

					if (meet > from[last]) {
						break;
					}

					last--;
				}

				last++;
				at[last] = i;
				from[last] = meet;
				from[last + 1] = Infinity;
			}

			for (let i = 0, k = 0; i < side; i++) {
				while (from[k + 1] < i) {
					k++;
				}

				field[n * start + i * step] = (i - at[k]) ** 2 + line[at[k]];
			}
		}

		yield;
	}

	return field.map(Math.sqrt);
}

/** A step of the work for each `yield` */
export function* workShoreLand(center: {x: number; z: number}, around: ShoreAround, rules: ShoreRules): Generator<void, ShoreLand> {
	const {scale} = around;
	const [x0, z0] = [center.x, center.z].map(v => Math.round(v / ShoreCell / 2) * 2 - ShoreSquares / 2);
	const placeOf = (i: number, j: number): [number, number] => [x0 * ShoreCell + (i + 0.5) * FineCell, z0 * ShoreCell + (j + 0.5) * FineCell];
	const wet = new Uint8Array(FineSide ** 2);
	const calm = new Uint8Array(FineSide ** 2);

	for (let i = 0; i < FineSide; i++) {
		for (let j = 0; j < FineSide; j++) {
			const [x, z] = placeOf(i, j);
			const isSea = around.isSea(x, z);

			wet[i * FineSide + j] = isSea === true ? 1 : 0;
			calm[i * FineSide + j] = isSea === null || isSea && around.isBelowWall(x, z) ? 1 : 0;
		}

		if (i % RowsAtOnce === RowsAtOnce - 1) {
			yield;
		}
	}

	const toLand = yield* getDistances(i => wet[i] === 0, FineSide);
	const toSea = yield* getDistances(i => wet[i] === 1, FineSide);
	const toCalm = yield* getDistances(i => calm[i] === 1, FineSide);
	/** Map units from the water's edge, above 0 out on the water */
	const out = new Float32Array(FineSide ** 2);

	for (let i = 0; i < out.length; i++) {
		out[i] = (wet[i] ? toLand[i] - 0.5 : 0.5 - toSea[i]) * FineCell;
	}

	yield;

	/** The mean of the cells around a corner: the edge comes in steps */
	const readCorner = (field: Float32Array, i: number, j: number): number => {
		let sum = 0;
		let count = 0;

		for (let u = Math.max(0, i * Fine - Fine); u < Math.min(FineSide, i * Fine + Fine); u++) {
			for (let v = Math.max(0, j * Fine - Fine); v < Math.min(FineSide, j * Fine + Fine); v++) {
				sum += field[u * FineSide + v];
				count++;
			}
		}

		return sum / count;
	};

	const [ground, beach, room, share] = [0, 1, 2, 3].map(() => new Float32Array(Corners ** 2));
	let hasBeach = false;

	for (let i = 0; i < Corners; i++) {
		for (let j = 0; j < Corners; j++) {
			const at = i * Corners + j;
			const [x, z] = [(x0 + i) * ShoreCell, (z0 + j) * ShoreCell];
			const way = readCorner(out, i, j);
			const land = around.getLand(x, z);

			share[at] = smoothstep(rules.calm[0], rules.calm[1], readCorner(toCalm, i, j) * FineCell / scale);

			if (way > 0) {
				const floor = around.getFloor(x, z);
				const depth = floor !== null && floor < 0 ? -floor : getSeaDepth(way / scale, rules.bed) * scale;

				ground[at] = Math.min(land, -Math.max(depth, LeastDepth * scale));
				room[at] = land - ground[at];
				hasBeach ||= share[at] > 0.5 && way < ShoreCell * 2;
			} else {
				ground[at] = land;
			}

			beach[at] = way > 0 ? ground[at] : Math.max(land, getSeaDepth(-way / scale, rules.rise) * scale);
		}

		if (i % RowsAtOnce === RowsAtOnce - 1) {
			yield;
		}
	}

	const hard = new Uint8Array(FineSide ** 2);

	for (let i = 0; i < FineSide; i++) {
		for (let j = 0; j < FineSide; j++) {
			const at = i * FineSide + j;
			const inland = -out[at] / scale;

			// nobody is asked about the land far behind, which has no end
			hard[at] = wet[at] === 0 && (inland > rules.runUp || around.isHard(...placeOf(i, j))) ? 1 : 0;
		}

		if (i % 4 === 3) {
			yield;
		}
	}

	for (const [ax, az, bx, bz] of around.walls) {
		const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (FineCell / 2)) || 1;

		for (let n = 0; n <= steps; n++) {
			const i = Math.floor((ax + (bx - ax) * n / steps - x0 * ShoreCell) / FineCell);
			const j = Math.floor((az + (bz - az) * n / steps - z0 * ShoreCell) / FineCell);

			if (i >= 0 && j >= 0 && i < FineSide && j < FineSide) {
				hard[i * FineSide + j] = 1;
			}
		}
	}

	return {x: x0, z: z0, ground, beach, room, share, hard, hasBeach};
}

/** What the waves run over at a place, map units above the still sea. NaN where nothing is known or there is no surf */
export function readShoreLand({x: x0, z: z0, beach, share, hard}: ShoreLand, x: number, z: number): number {
	const [u, v] = [x / ShoreCell - x0, z / ShoreCell - z0];

	if (!(u >= 0 && v >= 0 && u < ShoreSquares && v < ShoreSquares)) {
		return NaN;
	}

	const [i, j] = [Math.floor(u), Math.floor(v)];
	const at = i * Corners + j;
	const weights = getMapmoor().getCornerWeights(i, j, u - i, v - j);
	const read = (field: Float32Array): number =>
		field[at] * weights[0] + field[at + Corners] * weights[1] + field[at + 1] * weights[2] + field[at + Corners + 1] * weights[3];
	const height = read(beach);

	if (hard[Math.floor(u * Fine) * FineSide + Math.floor(v * Fine)]) {
		return Math.max(height, 0) + WallHeight;
	}

	return height < 0 ? height + (Deep - height) * (1 - read(share)) ** 2 : height;
}
