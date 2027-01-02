// The lanes of a tile on their way from the worker to the page (#1324): mapmoor's lane graph, and what of each lane only
// this game asks for. Sizes in meters, points are [north, east] from the corner of the tile
import type {LaneGraph} from "../../../mapmoor/roads";
import {getRoadRank, RoadRank} from "./cars";
import {CarRoads, getHighway} from "./traffic";

/** A road as the map has it, in map units */
export interface MappedRoad {
	roadClass: string;
	points: [number, number][];
	half: number;
	oneway: boolean;
	isBridge?: boolean;
}

export interface CarLane {
	/** Which vehicles go there */
	rank: RoadRank;
	/** From the middle of the lane to the kerb on its right */
	kerb: number;
	/** The stretches of it that are up on a deck, from and to, along the lane */
	decks: [number, number][];
}

export interface CarLanes {
	graph: LaneGraph;
	/** One for each of `graph.lanes` */
	lanes: CarLane[];
	/** Map units in a meter */
	scale: number;
	/** Meters of road in the tile, both ways, for each meter of lane that has room for a car: the rest is junctions and short pieces */
	density: number;
	/**
	 * One for each of `graph.connectors` where there are motorways (#1439): where a way through them gets onto a deck or leaves one,
	 * meters along it; 0 where it does not. A ramp joins for two hundred meters, and only the last of them are up on the bridge
	 */
	changes: number[];
}

const HardMaterials = ['asphalt', 'concrete'];

/** Is it in the lane graph: that leaves out what is not paved. There cars go as before */
export const hasLanes = (roadClass: string, material: string): boolean => HardMaterials.includes(material);

/** A lane lies on a road when it is this near to where the road has that lane, in meters */
const MaxOff = 0.25;
/** Shorter lanes have no room for a car and what it keeps free, in meters */
export const ShortLane = 7;
/** Map units */
const TileSize = 611.4962158203125;
/** A lane is measured against the decks every so many meters */
const DeckStep = 2;

interface Along {
	x: number;
	z: number;
	dx: number;
	dz: number;
}

/** Where one is after `distance` meters of a line, and which way it goes there */
function getAlong(points: [number, number][], distance: number): Along {
	let rest = distance;

	for (let i = 1; ; i++) {
		const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
		const length = Math.hypot(bx - ax, bz - az) || 1e-6;

		if (rest <= length || i === points.length - 1) {
			const [dx, dz] = [(bx - ax) / length, (bz - az) / length];

			return {x: ax + dx * rest, z: az + dz * rest, dx, dz};
		}

		rest -= length;
	}
}

const getLength = (points: [number, number][]): number => points.reduce(
	(sum, [x, z], i) => i === 0 ? 0 : sum + Math.hypot(x - points[i - 1][0], z - points[i - 1][1]), 0
);

/** How far the place is from where a road has its lane, `side` to the right of its middle: Infinity where the road goes another way */
function getOff(at: Along, points: [number, number][], side: number): number {
	let best = Infinity;

	for (let i = 1; i < points.length; i++) {
		const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
		const length = Math.hypot(bx - ax, bz - az) || 1e-6;
		const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
		const along = (at.x - ax) * dx + (at.z - az) * dz;

		if (Math.abs(dx * at.dx + dz * at.dz) > 0.95 && along > -0.5 && along < length + 0.5) {
			// to the right of who drives the lane; x is north and z east
			const aside = (at.z - az - dz * along) * at.dx - (at.x - ax - dx * along) * at.dz;

			best = Math.min(best, Math.abs(aside - side));
		}
	}

	return best;
}

/** What the game wants to know of each lane */
function describeLanes({lanes}: LaneGraph, mapped: MappedRoad[], scale: number): CarLane[] {
	const counts: number[] = [];

	lanes.forEach(({road, index}) => counts[road] = Math.max(counts[road] ?? 0, index + 1));

	const roads = mapped.filter(({points}) => points.length > 1).map(({points, half, roadClass, isBridge}) => {
		const own = points.map(([x, z]): [number, number] => [x / scale, z / scale]);
		const [xs, zs] = [own.map(([x]) => x), own.map(([, z]) => z)];
		const reach = half / scale + 1;

		return {
			points: own, half: half / scale, rank: getRoadRank(roadClass), isBridge: !!isBridge,
			minX: Math.min(...xs) - reach, maxX: Math.max(...xs) + reach, minZ: Math.min(...zs) - reach, maxZ: Math.max(...zs) + reach
		};
	});

	return lanes.map(({points, width, road, index, rank}) => {
		const kerb = (counts[road] - index - 0.5) * width;
		const length = getLength(points);
		const find = (at: Along, among: typeof roads): typeof roads[number] => {
			let [best, bestOff]: [typeof roads[number], number] = [null, MaxOff];

			for (const one of among) {
				if (at.x > one.minX && at.x < one.maxX && at.z > one.minZ && at.z < one.maxZ) {
					const off = getOff(at, one.points, one.half - kerb);

					if (off < bestOff) {
						[best, bestOff] = [one, off];
					}
				}
			}

			return best;
		};
		const decks: [number, number][] = [];
		const bridges = roads.filter(({isBridge}) => isBridge);
		const steps = bridges.length > 0 ? Math.max(1, Math.ceil(length / DeckStep)) : 0;

		const isUp = Array.from({length: steps + 1}, (_, i) => find(getAlong(points, i / steps * length), roads)?.isBridge);

		for (let i = 0; i < steps; i++) {
			const [from, to] = [i / steps * length, (i + 1) / steps * length];

			// not a step beyond its end, where there is no deck to stand on
			if (isUp[i] && isUp[i + 1]) {
				if (decks.length > 0 && decks[decks.length - 1][1] === from) {
					decks[decks.length - 1][1] = to;
				} else {
					decks.push([from, to]);
				}
			}
		}

		return {rank: find(getAlong(points, length / 2), roads)?.rank ?? (rank === 3 ? RoadRank.Main : RoadRank.Lane), kerb, decks};
	});
}

/** Where the ways through places on a motorway change between the ground and a deck */
function getChanges({lanes, connectors}: LaneGraph, own: CarLane[], mapped: MappedRoad[], scale: number): number[] {
	if (!lanes.some(({motorway}) => motorway)) {
		return [];
	}

	const bridges = mapped.filter(({isBridge, points}) => isBridge && points.length > 1)
		.map(({points, half}) => ({half: half / scale, points: points.map(([x, z]): [number, number] => [x / scale, z / scale])}));
	const isUpAtEnd = (i: number): boolean => own[i].decks.some(([, to]) => to > getLength(lanes[i].points) - DeckStep);
	const isUpAtStart = (i: number): boolean => own[i].decks.some(([from]) => from === 0);
	const isOnBridge = (at: Along): boolean => bridges.some(({points, half}) => getOff(at, points, 0) < half);

	return connectors.map(({from, to, points}) => {
		const [before, after] = [isUpAtEnd(from), isUpAtStart(to)];

		if (before === after) {
			return 0;
		}

		const length = getLength(points);
		const steps = Math.max(2, Math.ceil(length / DeckStep));
		const first = Array.from({length: steps - 1}, (_, i) => i + 1).find(i => isOnBridge(getAlong(points, i / steps * length)) === after);

		return (first ?? steps - 1) / steps * length;
	});
}

/** Meters of a road that are in the tile: its ends reach over the border */
const getOwnLength = ({points}: MappedRoad, scale: number): number => points.reduce((sum, [x, z], i) => {
	const [px, pz] = points[i - 1] ?? [x, z];
	const length = Math.hypot(x - px, z - pz);
	const steps = Math.ceil(length / 5);
	let own = 0;

	for (let n = 0; n < steps; n++) {
		const [sx, sz] = [px + (x - px) * (n + 0.5) / steps, pz + (z - pz) * (n + 0.5) / steps];

		own += sx >= 0 && sz >= 0 && sx < TileSize && sz < TileSize ? length / steps : 0;
	}

	return sum + own / scale;
}, 0);

function getDensity({lanes}: LaneGraph, roads: MappedRoad[], scale: number): number {
	const mapped = roads.filter(({roadClass}) => CarRoads.includes(roadClass) && !getHighway(roadClass)).reduce((sum, road) => sum + getOwnLength(road, scale) * (road.oneway ? 1 : 2), 0);
	const room = lanes.filter(({motorway}) => !motorway).reduce((sum, {points, rank, index}) => {
		const length = getLength(points);

		// of lanes side by side each has its share
		return sum + (rank > 1 && index === 0 && length >= ShortLane ? length : 0);
	}, 0);

	return room > 0 ? Math.max(1, Math.min(2, mapped / room)) : 1;
}

/** Flat numbers to hand over from the worker. `packGraph` is mapmoor's `packLaneGraph` */
export function packCarLanes(graph: LaneGraph, roads: MappedRoad[], scale: number, packGraph: (graph: LaneGraph) => Float32Array): Float32Array {
	const lanes = describeLanes(graph, roads, scale);
	const own = [
		scale, getDensity(graph, roads, scale), ...lanes.flatMap(({rank, kerb, decks}) => [rank, kerb, decks.length, ...decks.flat()]),
		...getChanges(graph, lanes, roads, scale)
	];
	const packed = packGraph(graph);
	const data = new Float32Array(1 + own.length + packed.length);

	data[0] = own.length;
	data.set(own, 1);
	data.set(packed, 1 + own.length);

	return data;
}

export function unpackCarLanes(data: Float32Array, unpackGraph: (data: Float32Array) => LaneGraph): CarLanes {
	const graph = unpackGraph(data.subarray(1 + data[0]));
	let at = 1;
	const [scale, density] = [data[at++], data[at++]];
	const lanes = graph.lanes.map((): CarLane => {
		const [rank, kerb, count] = [data[at++], data[at++], data[at++]];

		return {rank, kerb, decks: Array.from({length: count}, (): [number, number] => [data[at++], data[at++]])};
	});

	return {graph, lanes, scale, density, changes: Array.from(data.subarray(at, 1 + data[0]))};
}
