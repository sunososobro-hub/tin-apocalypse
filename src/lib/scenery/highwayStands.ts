import type {DeckIndex} from "../../../mapmoor/bridges";
import type {Barrier, EdgePoint, MotorwayEdges} from "../../../mapmoor/motorways";
import {HighwayData, HighwaySign, getPlates, SignFace, SignKinds} from "~/lib/scenery/highwaySigns";

// Where the things of the freeways stand (#1440): the sections of the barriers, gantries with their plates, kilometres, limits and lamps. mapmoor
// says where the edges of a freeway are, `highways.json` what is on the signs. Places are map units, x to the north and z to the east, `scale` of
// them a meter. The sizes of the models are those of meshmoor's `highway/`. Nothing is drawn here: three/highways.ts does

export type StandModel = 'concreteBarrier' | 'concreteBarrierEnd' | 'steelGuardrail' | 'steelGuardrailEnd' | 'steelGuardrailStart' | 'gantryLeg' | 'gantryBay' |
	'signCantilever' | 'signGreenLarge' | 'signGreenMedium' | 'signGreenExit' | 'kilometrePlate' | 'speedPlate' | 'highwayLamp' | 'highwayLampDouble';

export interface HighwayStand {
	model: StandModel;
	x: number;
	y: number;
	z: number;
	/** One meter along the x axis of the model: it climbs with a barrier and is a little longer or shorter where sections have to fit */
	along: [number, number, number];
	face?: SignFace;
}

export interface HighwayRules {
	/** Meters between two lamps, and how far from a ramp they go */
	lampEvery: number;
	lampReach: number;
}

const Section = 4;
const Bay = 2;
/** Of the truss of a gantry: where the plates hang, above the road and before the middle of it */
const Level = 7.2;
const Hang = 0.42;
/** The two places for a plate on the arm, from its post: a large one and a medium one */
const ArmAt = {large: 4, medium: 3.6};
const Plate = 4.8;
/** Meters from the barrier to what stands behind it on the ground, and to a big post, whose foot is wide. On a bridge small things stand on the barrier */
const Behind = 0.6;
const BigBehind = 0.95;
const BigOnBridge = 0.45;
/** From the edge of the pavement to the middle of the barrier */
const ToBarrier = 0.3;
/** Meters: an edge has a barrier when one of its points is no further than that. They are 4 m apart */
const ToWall = 3;
/** Sections to each side whose heights count for that of a barrier on the land, and meters it may hang over the ground or sink into it */
const LevelOver = 3;
const Float = 0.12;
const Sink = 0.35;
/** What a deck has to be above the road for a gantry to stand below it, and for a lamp */
const GantryHigh = 8.6;
const LampHigh = 13.2;
/** A road that is wider has arms */
const WidestSpan = 27;
/** Cells of the lists by place, meters */
const Cell = 40;

type Vector = [number, number];
type Solid = [number, number, number];

const rightOf = ([x, z]: Vector): Vector => [-z, x];
/** The x axis of something whose front (+z) looks that way */
const facing = ([x, z]: Vector): Solid => [z, 0, -x];

/** On the land a barrier does not follow every bump between the roads: it sinks into some and its foot hides the gap below at others */
function levelOut(places: Solid[], scale: number): void {
	const heights = places.map(([, y]) => y);

	places.forEach((place, i) => {
		let [sum, all] = [0, 0];

		for (let k = -LevelOver; k <= LevelOver; k++) {
			const weight = LevelOver + 1 - Math.abs(k);

			sum += (heights[i + k] ?? heights[i]) * weight;
			all += weight;
		}

		place[1] = Math.min(heights[i] + Float * scale, Math.max(heights[i] - Sink * scale, sum / all));
	});
}

/** The sections of one barrier, one after the other from its start, and its ends */
export function layBarrier({kind, isMedian, traffic, points}: Barrier, scale: number, isOpen: [start: boolean, end: boolean]): HighwayStand[] {
	const runs = [0];

	for (let i = 1; i < points.length; i++) {
		runs.push(runs[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]));
	}

	const length = runs[runs.length - 1];
	const count = Math.max(1, Math.round(length / scale / Section));
	let step = 1;
	const getAt = (run: number): Solid => {
		while (step < runs.length - 1 && runs[step] < run) {
			step++;
		}

		const t = (run - runs[step - 1]) / (runs[step] - runs[step - 1] || 1);

		return [0, 1, 2].map(k => points[step - 1][k] + (points[step][k] - points[step - 1][k]) * t) as Solid;
	};
	const places = Array.from({length: count + 1}, (_, i) => getAt(length * i / count));

	if (kind !== 'bridge') {
		levelOut(places, scale);
	}

	const isSteel = kind === 'outer' && !isMedian;
	// The steel one turns its front to the traffic
	const turn = isSteel ? traffic : 1;
	const stands: HighwayStand[] = [];

	for (let i = 0; i < count; i++) {
		const [a, b] = [places[i], places[i + 1]];
		const [x, y, z] = a.map((v, k) => (v + b[k]) / 2);

		stands.push({model: isSteel ? 'steelGuardrail' : 'concreteBarrier', x, y, z, along: a.map((v, k) => (b[k] - v) / Section * turn) as Solid});
	}

	for (const atEnd of [false, true]) {
		if (!isOpen[atEnd ? 1 : 0]) {
			continue;
		}

		const [x, y, z] = places[atEnd ? count : 0];
		const [a, b] = atEnd ? [places[count - 1], places[count]] : [places[1], places[0]];
		const long = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
		const out = a.map((v, k) => (b[k] - v) / long * scale) as Solid;

		if (isSteel) {
			// whichever end it is, the plate goes on to the same side of the posts
			const isLast = atEnd === (turn === 1);

			stands.push({model: isLast ? 'steelGuardrailEnd' : 'steelGuardrailStart', x, y, z, along: isLast ? out : out.map(v => -v) as Solid});
		} else {
			stands.push({model: 'concreteBarrierEnd', x, y, z, along: out});
		}
	}

	return stands;
}

/** Things by the cell they lie in, to ask what is near a place */
class Near<T> {
	private readonly cells: Map<string, T[]> = new Map();

	public constructor(private readonly size: number) {
	}

	public add(x: number, z: number, thing: T): void {
		const key = `${Math.floor(x / this.size)} ${Math.floor(z / this.size)}`;
		const cell = this.cells.get(key);

		if (cell) {
			cell.push(thing);
		} else {
			this.cells.set(key, [thing]);
		}
	}

	/** All within one cell, and some further away */
	public *at(x: number, z: number): Generator<T> {
		const [i, j] = [Math.floor(x / this.size), Math.floor(z / this.size)];

		for (let a = i - 1; a <= i + 1; a++) {
			for (let b = j - 1; b <= j + 1; b++) {
				for (const thing of this.cells.get(`${a} ${b}`) ?? []) {
					yield thing;
				}
			}
		}
	}
}

interface Edge {at: EdgePoint; way: Vector; side: 1 | -1; isBridge: boolean}

/** An edge of the road beside a sign: how far to the right of it, its height */
interface Side {out: number; y: number; isBridge: boolean}

/** True where the line ends for good, and not only because the next piece of it is another line */
function findOpenEnds(barriers: Barrier[], scale: number): [boolean, boolean][] {
	const ends = new Near<{x: number; y: number; z: number; from: number}>(Cell * scale);

	barriers.forEach(({points}, from) => [points[0], points[points.length - 1]].forEach(([x, y, z]) => ends.add(x, z, {x, y, z, from})));

	return barriers.map(({points}, from) => [points[0], points[points.length - 1]].map(([x, y, z]) => {
		for (const end of ends.at(x, z)) {
			if (end.from !== from && Math.hypot(end.x - x, end.z - z) < 1.2 * scale && Math.abs(end.y - y) < 2 * scale) {
				return false;
			}
		}

		return true;
	}) as [boolean, boolean]);
}

const isFree = (decks: DeckIndex, x: number, y: number, z: number, high: number, scale: number): boolean =>
	!decks.getHeights(x, z).some(h => h > y + 2 * scale && h < y + high * scale);

export interface HighwayPlacing {
	edges: MotorwayEdges;
	/** One of all decks, to see what is overhead */
	decks: DeckIndex;
	scale: number;
	rules: HighwayRules;
	/** Null while the file has not come: then there are only barriers */
	data: HighwayData | null;
	/** The signs of the land around, and the places with ramps. In map units */
	signs: {x: number; z: number; sign: HighwaySign}[];
	junctions: {x: number; z: number}[];
	/** False where the ground is not loaded: an end there is none */
	isLoaded?: (x: number, z: number) => boolean;
}

/** Everything that stands along the freeways. One step after the other: a city has thousands */
export default function *placeHighways({edges, decks, scale, rules, data, signs, junctions, isLoaded}: HighwayPlacing): Generator<void, HighwayStand[]> {
	const {barriers, shoulders} = edges;
	const stands: HighwayStand[] = [];
	const open = findOpenEnds(barriers, scale);
	let steps = 0;

	for (const [i, barrier] of barriers.entries()) {
		const {points} = barrier;
		const isOpen = open[i].map((is, atEnd) => {
			const [[x, , z], [px, , pz]] = atEnd ? [points[points.length - 1], points[points.length - 2]] : [points[0], points[1]];
			const long = Math.hypot(x - px, z - pz) || 1;

			return is && (isLoaded?.(x + (x - px) / long * 12 * scale, z + (z - pz) / long * 12 * scale) ?? true);
		}) as [boolean, boolean];

		for (const stand of layBarrier(barrier, scale, isOpen)) {
			stands.push(stand);
		}

		if (++steps % 20 === 0) {
			yield;
		}
	}

	yield;

	if (!data) {
		return stands;
	}

	const near = new Near<Edge>(Cell * scale);
	const walls = new Near<EdgePoint>(ToWall * scale);

	barriers.forEach(({points}) => points.forEach(point => walls.add(point[0], point[2], point)));

	/** Where a ramp runs beside it there is no barrier: that is not where the road ends, and nothing may stand there */
	const hasBarrier = ([x, y, z]: EdgePoint): boolean => {
		for (const [bx, by, bz] of walls.at(x, z)) {
			if (Math.hypot(bx - x, bz - z) < ToWall * scale && Math.abs(by - y) < 1.5 * scale) {
				return true;
			}
		}

		return false;
	};

	for (const {edge, side, isBridge} of shoulders) {
		edge.forEach((at, i) => {
			if (!hasBarrier(at)) {
				return;
			}

			const [a, b] = [edge[Math.max(0, i - 1)], edge[Math.min(edge.length - 1, i + 1)]];
			const long = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;

			near.add(at[0], at[2], {at, way: [(b[0] - a[0]) / long, (b[2] - a[2]) / long], side, isBridge});
		});
	}

	yield;

	/** The edges of the road that runs through a place that way. The left one is null where there is none near */
	const findSides = (x: number, z: number, way: Vector): [left: Side | null, right: Side] | null => {
		const right = rightOf(way);
		const sides: Record<1 | -1, Side[]> = {1: [], [-1]: []};

		for (const {at, way: own, side, isBridge} of near.at(x, z)) {
			const [dx, dz] = [at[0] - x, at[2] - z];
			const out = dx * right[0] + dz * right[1];

			if (own[0] * way[0] + own[1] * way[1] > 0.9 && Math.abs(dx * way[0] + dz * way[1]) < 4 * scale && out * side > 1.5 * scale && Math.abs(out) < 28 * scale) {
				sides[side].push({out, y: at[1], isBridge});
			}
		}

		let best: [Side, Side] = null;

		for (const a of sides[-1]) {
			for (const b of sides[1]) {
				// two decks may lie above each other
				if (Math.abs(a.y - b.y) < 1.5 * scale && (!best || b.out - a.out < best[1].out - best[0].out)) {
					best = [a, b];
				}
			}
		}

		const [nearest] = sides[1].sort((a, b) => a.out - b.out);

		return best ?? (nearest ? [null, nearest] : null);
	};

	const putSign = (px: number, pz: number, way: Vector, sign: HighwaySign): boolean => {
		const sides = findSides(px, pz, way);

		if (!sides) {
			return false;
		}

		const [left, right] = sides;
		const across = rightOf(way);
		const at = (out: number): Vector => [px + across[0] * out, pz + across[1] * out];
		const along: Solid = [across[0] * scale, 0, across[1] * scale];
		const {stand, faces, isMedium} = getPlates(data, sign);
		const edge = right.out + ToBarrier * scale;
		const big = edge + (right.isBridge ? BigOnBridge : BigBehind) * scale;

		if (stand === 'km' || stand === 'speed') {
			const [x, z] = at(edge + (right.isBridge ? 0 : Behind) * scale);

			stands.push({model: stand === 'km' ? 'kilometrePlate' : 'speedPlate', x, y: right.y, z, along, face: faces[0]});

			return true;
		}

		const y = Math.max(left?.y ?? right.y, right.y);
		const isClear = (out: number): boolean => isFree(decks, ...[at(out)[0], y, at(out)[1]] as Solid, GantryHigh, scale);
		const hang = (out: number, face: SignFace, model: StandModel = 'signGreenLarge'): void => {
			const [x, z] = at(out);

			stands.push({model, x: x - way[0] * Hang * scale, y: y + Level * scale, z: z - way[1] * Hang * scale, along, face});
		};

		const first = left && left.out - ToBarrier * scale;
		const span = left ? big - first : Infinity;

		if (stand === 'gantry' && span <= WidestSpan * scale && span > (Plate * 2 + 1.5) * scale) {
			if (![first, (first + big) / 2, big].every(isClear)) {
				return false;
			}

			const bays = Math.max(1, Math.round(span / scale / Bay));
			const long = span / bays;
			const middles = [first + Math.max(Plate / 2 + 0.5, span / scale * 0.27) * scale, big - Math.max(Plate / 2 + 0.5, span / scale * 0.25) * scale];

			for (const out of [first, big]) {
				const [x, z] = at(out);

				stands.push({model: 'gantryLeg', x, y, z, along});
			}

			for (let i = 0; i < bays; i++) {
				const [x, z] = at(first + (i + 0.5) * long);

				stands.push({model: 'gantryBay', x, y, z, along: [across[0] * long / Bay, 0, across[1] * long / Bay]});
			}

			faces.forEach((face, i) => hang(middles[i], face));

			return true;
		}

		const middle = big - (isMedium ? ArmAt.medium : ArmAt.large) * scale;

		if (!isClear(big) || !isClear(middle)) {
			return false;
		}

		const [x, z] = at(big);

		stands.push({model: 'signCantilever', x, y, z, along});
		// what the gantry would have on its right
		hang(middle, faces[faces.length - 1], isMedium ? 'signGreenMedium' : 'signGreenLarge');

		return true;
	};

	/** At the tip of land between the road and the ramp, where the barriers begin again */
	const putExit = (px: number, pz: number, way: Vector, sign: HighwaySign): boolean => {
		const across = rightOf(way);
		let best: {along: number; at: EdgePoint; way: Vector} = null;

		for (const {points} of starts.at(px, pz)) {
			const [at, next] = points;
			const [dx, dz] = [at[0] - px, at[2] - pz];
			const [ahead, out] = [dx * way[0] + dz * way[1], dx * across[0] + dz * across[1]];
			const long = Math.hypot(next[0] - at[0], next[2] - at[2]) || 1;
			const own: Vector = [(next[0] - at[0]) / long, (next[2] - at[2]) / long];

			if (ahead > 8 * scale && ahead < 190 * scale && out > scale && out < 22 * scale && own[0] * way[0] + own[1] * way[1] > 0.8 && (!best || ahead < best.along)) {
				best = {along: ahead, at, way: own};
			}
		}

		if (!best) {
			return false;
		}

		stands.push({
			model: 'signGreenExit', x: best.at[0] + best.way[0] * 4 * scale, y: best.at[1], z: best.at[2] + best.way[1] * 4 * scale,
			along: [across[0] * scale, 0, across[1] * scale], face: getPlates(data, sign).faces[0]
		});

		return true;
	};
	const starts = new Near<Barrier>(200 * scale);

	barriers.filter(({isMedian}) => !isMedian).forEach(barrier => starts.add(barrier.points[0][0], barrier.points[0][2], barrier));

	for (const {x, z, sign} of signs) {
		const turn = sign[2] * Math.PI / 180;
		const way: Vector = [Math.cos(turn), Math.sin(turn)];

		if (sign[3] === SignKinds.exit) {
			putExit(x, z, way, sign);
		} else {
			// A little back or ahead where a bridge is in the way
			[0, -25, -50, 25].some(more => putSign(x + way[0] * more * scale, z + way[1] * more * scale, way, sign));
		}

		if (++steps % 10 === 0) {
			yield;
		}
	}

	const reach = rules.lampReach * scale;
	const ramps = new Near<{x: number; z: number}>(reach);
	const lamps = new Near<{x: number; z: number}>(Cell * scale);

	junctions.forEach(at => ramps.add(at.x, at.z, at));

	// In the middle with two arms, and where there is no middle at the edge with one
	for (const isDouble of [true, false]) {
		for (const {points, isMedian, isShared, traffic, kind} of barriers) {
			if (isDouble ? !(isMedian && isShared) : isMedian) {
				continue;
			}

			for (let i = 1; i < points.length; i++) {
				const [[ax, ay, az], [bx, by, bz]] = [points[i - 1], points[i]];
				const long = Math.hypot(bx - ax, bz - az);

				if (!long) {
					continue;
				}

				// Where they stand hangs on the map, not on where the line begins: that changes as tiles come in
				const [a, b] = Math.abs(bx - ax) > Math.abs(bz - az) ? [ax, bx] : [az, bz];
				const every = rules.lampEvery * scale;
				const mark = Math.max(Math.floor(a / every), Math.floor(b / every)) * every;
				const t = (mark - a) / (b - a);

				if (!(t > 0 && t <= 1)) {
					continue;
				}

				const way: Vector = [(bx - ax) / long, (bz - az) / long];
				const side = rightOf(way).map(v => v * traffic) as Vector;
				const back = isDouble || kind === 'bridge' ? 0 : Behind * scale;
				const [x, y, z] = [ax + (bx - ax) * t - side[0] * back, ay + (by - ay) * t, az + (bz - az) * t - side[1] * back];

				if (![...ramps.at(x, z)].some(at => Math.hypot(at.x - x, at.z - z) < reach) || !isFree(decks, x, y, z, LampHigh, scale) ||
					[...lamps.at(x, z)].some(at => Math.hypot(at.x - x, at.z - z) < (isDouble ? 0.5 : 1.25) * every)) {
					continue;
				}

				lamps.add(x, z, {x, z});
				stands.push({
					model: isDouble ? 'highwayLampDouble' : 'highwayLamp', x, y, z,
					along: isDouble ? [way[0] * scale, 0, way[1] * scale] : facing([side[0] * scale, side[1] * scale])
				});
			}

			if (++steps % 20 === 0) {
				yield;
			}
		}
	}

	return stands;
}
