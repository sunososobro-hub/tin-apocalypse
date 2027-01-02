// Traffic that keeps to its lanes (#1324): it turns where the arrows on the road let it, goes on over the border of a tile, and
// waits at the stop line for the lights and for whoever crosses. Which lanes there are and where they lead is mapmoor's lane
// graph; here is only who drives on them. Motorways and ramps are in it too (#1439): how one drives there is freeFlow.ts. Pure numbers: no drawing. Every number here is 估, a guess.
// 自己寫 traffic：partmoor 沒有車流零件，這裡接的是這款遊戲的車種、撞車和上車
import type {LaneGraph} from "../../../mapmoor/roads";
import {unpackCarLanes} from "./carLanes";
import {CarKinds, isForHighway, RoadRank} from "./cars";
import {isInTheWay} from "./footprint";
import FreeFlow, {Favour, FreeWay, getMeetings, isFlowing} from "./freeFlow";
import {getCruise, HighwayMargin} from "./highway";
import RoadObstacles, {Box} from "./roadObstacles";
import {createLane, createVehicle, CrossGap, getFootprint, getSpacing, isHeldUp, Lane, place, placeCar, Placed, Shown, Speed, StopGap, Vehicle} from "./traffic";
import {Tuning} from "./tuning";

/** What of mapmoor is used here */
export interface LaneTools {
	unpackLaneGraph(data: Float32Array): LaneGraph;
	joinLaneGraphs(from: LaneGraph, to: LaneGraph, offset: [number, number]): [number, number][];
}

/** A tile with lanes: its corner in map units */
export interface LaneTile {
	lanes: Float32Array;
	x: number;
	z: number;
}

/** What traffic stops for on one level: on the ground, or up on the bridges */
export interface Level {
	person: {x: number; z: number} | null;
	/** What was seen in the last frame */
	others: readonly Shown[];
}

/**
 * What is beyond the border of the tiles there are, at a place just over it (#1460). `coming`: a tile on its way, they wait for it.
 * `unseen`: none, for the camera does not look there and only what it sees is fetched. Nobody sees them go either, so they drive
 * off, and others come from there. `nothing`: a tile without any lanes, the road ends
 */
export type Beyond = 'coming' | 'unseen' | 'nothing';

/** What the page knows of the surroundings. Map units */
export interface Surroundings {
	getBeyond(x: number, z: number): Beyond;
	/** Is this in the picture */
	isSeen(x: number, z: number): boolean;
	/** Can something stand there on this lane: is the deck of its bridge here, or the ground. Asked for motorways, in sight only */
	isThere?(lane: Lane, at: Placed): boolean;
	/** How many of the vehicles of motorways there are, 0 to 1: fewer where the picture is a light one */
	highwayShare?: number;
}

interface Junction {
	/** Meters around the world: no two change their lights together */
	shift: number;
	hasSignals: boolean;
	/** The direction of its biggest road */
	axis: number;
	/** All ways through it */
	ways: Track[];
}

/** A lane, a piece of one where a bridge begins or ends, or a way through a junction. Lengths in meters */
export interface Track extends Lane {
	/** The ways on. None at the border of a tile whose neighbour is not there, and where nobody may drive on */
	next: Track[];
	before: Track[];
	/** The way through a junction that this is, null on a lane */
	way: {turn: 'left' | 'ahead' | 'right' | 'back'; junction: Junction} | null;
	/** Cars wait this much farther back, behind the scooters */
	scooterBox: number;
	/** 0 or 1: with whom it has green */
	phase: number;
	/** Driveways and parking: nobody starts there or goes there if there is another way */
	isSmall: boolean;
	/** It leads nowhere, sooner or later */
	isDead: boolean;
	/** It ends, or begins, at a border nobody looks at: they leave there, and come from there */
	isWayOut: boolean;
	isWayIn: boolean;
	/** Map units: a circle around it */
	x: number;
	z: number;
	reach: number;
	/** Within sight, or next to one that is */
	isActive: boolean;
	isNear: boolean;
	isMountain: boolean | null;
	/** How many vehicles it began with; null before that */
	fresh: number | null;
	/** For lanes side by side: how many of the vehicles of their direction are for this one */
	share: number;
	/**
	 * Ways through the same junction from other lanes that come too near this one, each with the metres along it from which on
	 * one has passed this one, or, where both lead to the same lane, is far enough ahead to be followed (#1460); null until
	 * somebody asks
	 */
	conflicts: Map<Track, number> | null;
	/** m/s: how fast one drives through it */
	pace: number;
	/** Map units: what it lies within */
	box: Box;
	/** A piece of a way through a place where roads part or join and nobody stops (#1439), and how far along it this piece begins */
	free?: {way: FreeWay; at: number};
	/** All ways on are motorways: nothing for scooters */
	isForCars: boolean;
	/** On a motorway. False: its deck or the ground is not here yet */
	isOpen: boolean;
	/** It leads to an end before one's eyes: whoever drove in would only join those who wait there */
	isBlind: boolean;
	/** Only for now: that is the border of a tile on its way */
	isComing: boolean;
	/** Meters from the next one that drives in to the one before it, 0 until it is drawn */
	gap: number;
	/** So many times as far from each other are the vehicles on a lane of a motorway that soon ends, or that others come onto */
	thin: number;
}

/** Somebody on a way through a junction. `tail`: how far along it its rear has come, metres; -Infinity before it is there */
interface User {
	vehicle: Vehicle;
	tail: number;
}

export interface DriverState {
	/** m/s */
	speed: number;
	/** The way through a junction it has been let into */
	pass: Track | null;
	/** The one it waits for while others cross, and for how many seconds it has stood at the line with no red light */
	wanted: Track | null;
	waited: number;
	/** The same with the red lights: of those who have waited too long, who goes first (#1460) */
	stood: number;
	/** The way it would take if there were room behind the junction. Who leads to the same lane lets it go first in time */
	crowded: Track | null;
	/** What `waited` was when it last thought of another way */
	rethought: number;
	/** Where it has found room between the others, and behind whom */
	admitted: Map<FreeWay, Set<Vehicle>>;
	/** Seconds it has crept along or stood on a motorway: the whole queue before a lane that ends has waited, not only the first of it */
	queued?: number;
	/** Whom it lets in */
	letsIn?: Favour | null;
}

interface Net {
	tile: LaneTile;
	graph: LaneGraph;
	scale: number;
	size: number;
	tracks: Track[];
	/** The first and the last piece of each lane of the graph */
	lanes: {first: Track; last: Track}[];
}

/** m/s, through a bend at a junction: at the least, and m/s² towards the side in a wide one (#1460) */
const TurnSpeed = 4.5;
const TurnPull = 2;
/** Meters: nobody waits for a person farther off */
const PersonReach = 15;
/** m/s² */
const Pull = 2.5;
const Brake = 4;
/** Seconds of green for the one direction, then of red for both */
const Green = 18;
const Clear = 3;
/** Meters: ways through a junction that come nearer to each other are not driven at the same time */
const ConflictGap = 2.4;
/** Meters a vehicle knows its way ahead: the longest bus, one before it, and the way to a stop */
const Foresight = 32;
/** Who turned off before it is looked at from this near on */
const Near = 10;
/** Behind it: its last axle */
const Trail = 14;
/** So much beyond what one sees nobody sees a vehicle come or go, half a bus and a second of driving */
const OutOfSight = 14;
/** Vehicles that come in each second, at the most, where the traffic is thinner than it should be */
const MostNew = 4;
/** Seconds: who has waited so long for others to cross goes before them; who waits for room behind the junction thinks of another way */
const Patience = 8;
const Rethink = 4;
/** Ways straight on are taken so many times as often as turns */
const AheadShare = 3;
/** Map units */
const TileSize = 611.4962158203125;
const MountainGrid = 100;
/** Meters over the border that it is asked what is there */
const OverBorder = 5;
/** m/s: slower than that on a motorway is a queue */
const Creeping = 5;
/** How much thinner the traffic is on a lane that ends, and for each lane that comes onto it; over so many places ahead, and at the most */
const ThinEnding = 3;
const ThinJoined = 0.8;
const ThinAhead = 3;
const MostThin = 5;
/** Who drives onto a motorway out of sight keeps behind others this far ahead, meters */
const MostGap = 150;
/** As it is without a page: whatever is not there yet will come, and all of it is in sight */
const Usual: Surroundings = {getBeyond: () => 'coming', isSeen: () => true};

const getLength = (points: [number, number][], scale: number): number => points.reduce(
	(sum, [x, z], i) => i === 0 ? 0 : sum + Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) / scale, 0
);

/** The piece of a line between two lengths along it, map units */
function cut(points: [number, number][], from: number, to: number): [number, number][] {
	const piece: [number, number][] = [];
	let along = 0;

	for (let i = 1; i < points.length; i++) {
		const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
		const length = Math.hypot(bx - ax, bz - az);
		const at = (distance: number): [number, number] => {
			const t = length > 0 ? (distance - along) / length : 0;

			return [ax + (bx - ax) * t, az + (bz - az) * t];
		};

		if (along + length > from && along < to) {
			if (piece.length === 0) {
				piece.push(at(Math.max(from, along)));
			}

			piece.push(at(Math.min(to, along + length)));
		}

		along += length;
	}

	return piece.length > 1 ? piece : points.slice(0, 2);
}

/** The nearest that two lines come to each other, map units */
function getGap(a: [number, number][], b: [number, number][]): number {
	const toSegment = ([x, z]: [number, number], [ax, az]: [number, number], [bx, bz]: [number, number]): number => {
		const [dx, dz] = [bx - ax, bz - az];
		const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));

		return Math.hypot(ax + dx * t - x, az + dz * t - z);
	};
	const side = ([ax, az]: [number, number], [bx, bz]: [number, number], [x, z]: [number, number]): number =>
		(bx - ax) * (z - az) - (bz - az) * (x - ax);
	let gap = Infinity;

	for (let i = 1; i < a.length; i++) {
		for (let j = 1; j < b.length; j++) {
			const [p, q, r, s] = [a[i - 1], a[i], b[j - 1], b[j]];

			if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) {
				return 0;
			}

			gap = Math.min(gap, toSegment(p, r, s), toSegment(q, r, s), toSegment(r, p, q), toSegment(s, p, q));
		}
	}

	return gap;
}

/** Somebody at a junction who has been patient */
interface Waiting {
	vehicle: Vehicle;
	wanted: Track | null;
	crowded: Track | null;
	stood: number;
}

const getHeading = ([ax, az]: [number, number], [bx, bz]: [number, number]): number => Math.atan2(bx - ax, bz - az);
const isCarFor = ({type, kind}: Vehicle, {road}: Lane): boolean => type !== 'car' || CarKinds[kind].from <= road.rank;

export default class LaneTraffic {
	private readonly nets: Map<Float32Array, Net> = new Map();
	private active: Track[] = [];
	/** Where one looks from, and how far; map units */
	private sight: {x: number; z: number; reach: number} = {x: 0, z: 0, reach: 0};
	/** What one sees: lanes and ways through junctions, with their vehicles */
	public near: Track[] = [];
	private clock: number = 0;
	/** Map units in a meter */
	private scale: number = 1;
	private around: Surroundings = Usual;
	/** The lanes cut off by a border with no tile of lanes behind it, and what was there when they were joined */
	private borders: {track: Track; x: number; z: number; isEnd: boolean; beyond: Beyond}[] = [];
	/** What is left on lanes of tiles that are gone, after the traffic has stopped for good: whoever took a car has it */
	private readonly kept: Map<string, Vehicle[]> = new Map();
	private readonly states: WeakMap<Vehicle, DriverState> = new WeakMap();
	/** Is there a motorway in any of the tiles: without one all is as it was before there were any */
	private hasHighways: boolean = false;
	private readonly flow: FreeFlow = new FreeFlow({
		isWayOff: (track): boolean => this.isWayOff(track), getState: (vehicle): DriverState => this.getState(vehicle)
	});
	private readonly obstacles: RoadObstacles<Track> = new RoadObstacles();

	public constructor(private readonly tools: LaneTools, private readonly random: () => number = Math.random) {
	}

	/**
	 * Once a second: the lanes around a place
	 * @param tiles those the place is near to
	 * @param reach of what is seen, map units
	 * @param isStopped for good: nobody drives in any more
	 * @param isMountain is it in the mountains there; null if that cannot be said yet. Asked for the corners of a wide grid only
	 * @param around what there is beyond the tiles
	 */
	public look(
		tiles: readonly LaneTile[], x: number, z: number, reach: number, scale: number, isStopped: boolean,
		isMountain: (x: number, z: number) => boolean | null, around: Surroundings = Usual
	): void {
		this.around = around;

		if (!this.setTiles(tiles, isStopped) && this.borders.some(border => around.getBeyond(border.x, border.z) !== border.beyond)) {
			this.join();
		}

		this.sight = {x, z, reach: reach + OutOfSight * scale};
		this.scale = scale;

		const before = this.active;

		before.forEach(track => track.isActive = track.isNear = false);
		this.near = [];

		for (const {tracks} of this.nets.values()) {
			for (const track of tracks) {
				if (Math.hypot(track.x - x, track.z - z) < reach + track.reach && isWithin(track, x, z, reach)) {
					track.isNear = track.isActive = true;
					this.near.push(track);
				}
			}
		}

		this.active = [...this.near];

		// what is fast comes from farther off
		for (const track of this.hasHighways ? Array.from(this.nets.values()).flatMap(({tracks}) => tracks) : []) {
			const wide = reach + HighwayMargin * scale;

			if (!track.isActive && isFlowing(track) && Math.hypot(track.x - x, track.z - z) < wide + track.reach && isWithin(track, x, z, wide)) {
				track.isActive = true;
				this.active.push(track);
			}
		}

		// one lane more on all sides, out of sight: there the traffic comes in and goes
		const add = (track: Track): void => {
			if (!track.isActive) {
				track.isActive = true;
				this.active.push(track);
			}
		};

		for (const track of this.near) {
			for (const other of [...track.next, ...track.before]) {
				if (isFlowing(other)) {
					continue;
				}

				add(other);

				if (other.way) {
					[...other.next, ...other.before].forEach(add);
				}
			}
		}

		if (!isStopped) {
			for (const track of before) {
				if (!track.isActive) {
					track.vehicles = [];
					track.fresh = null;
				}
			}
		}

		if (this.hasHighways) {
			this.lookAtHighways();
		}

		for (const track of this.active) {
			this.fill(track, scale, isStopped, isMountain);
		}

		if (!isStopped) {
			this.letIn();
			this.active.filter(isFlowing).forEach(track => this.letOnHighway(track));
		}
	}

	/** @returns whether there are others than before */
	private setTiles(tiles: readonly LaneTile[], isStopped: boolean): boolean {
		const wanted = new Set(tiles.map(({lanes}) => lanes));
		const gone = Array.from(this.nets.values()).filter(({tile}) => !wanted.has(tile.lanes));
		// one at a time: a tile takes some milliseconds
		const come = tiles.filter(({lanes}) => !this.nets.has(lanes)).slice(0, isStopped ? Infinity : 1);

		if (gone.length + come.length === 0) {
			return false;
		}

		const lost = new Set(gone.flatMap(({tracks}) => tracks));

		for (const {tile, tracks} of gone) {
			this.nets.delete(tile.lanes);

			for (const track of tracks) {
				if (isStopped && track.fresh !== null) {
					track.vehicles.forEach(vehicle => delete vehicle.route);
					this.kept.set(getKey(track), track.vehicles);
				}

				track.isActive = track.isNear = false;
				// nothing leads here any more
				track.next = [];
			}
		}

		this.active = this.active.filter(({isActive}) => isActive);
		come.forEach(tile => this.nets.set(tile.lanes, this.createNet(tile)));
		this.join();

		// whoever meant to go to a tile that is gone finds another way
		for (const track of this.active) {
			for (const {route} of track.vehicles) {
				const end = route?.ahead.findIndex(piece => lost.has(piece as Track)) ?? -1;

				if (end >= 0) {
					route.ahead.length = end;
				}
			}
		}

		return true;
	}

	private createNet(tile: LaneTile): Net {
		const {graph, lanes: own, scale, density, changes} = unpackCarLanes(tile.lanes, data => this.tools.unpackLaneGraph(data));
		const counts: number[] = [];

		graph.lanes.forEach(({road, index}) => counts[road] = Math.max(counts[road] ?? 0, index + 1));

		const toMap = (points: [number, number][]): [number, number][] => points.map(([x, z]) => [tile.x + x * scale, tile.z + z * scale]);
		const create = (points: [number, number][], width: number, kerb: number, rank: RoadRank, isBridge: boolean): Track => {
			const [xs, zs] = [points.map(([x]) => x), points.map(([, z]) => z)];
			const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];

			return {
				road: {points, half: width / 2 * scale, oneway: true, rank, kerb: kerb * scale, ...(isBridge && {isBridge})},
				length: getLength(points, scale), vehicles: [], next: [], before: [], way: null, scooterBox: 0, phase: 0, isSmall: false, isDead: false, isWayOut: false, isWayIn: false,
				x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, reach: Math.hypot(maxX - minX, maxZ - minZ) / 2,
				isActive: false, isNear: false, isMountain: null, fresh: null, share: 1, conflicts: null, pace: Speed,
				box: [minX, minZ, maxX, maxZ], isForCars: false, isOpen: true, isBlind: false, isComing: false, gap: 0, thin: 1
			};
		};
		const tracks: Track[] = [];
		const lanes = graph.lanes.map(({points, width, rank, road, scooterBox, motorway}, i) => {
			const line = toMap(points);
			const length = getLength(line, 1);
			const cuts = own[i].decks.flat().map(at => at * scale).filter(at => at > scale && at < length - scale);

			cuts.unshift(0);
			cuts.push(length);

			const pieces = cuts.slice(1).map((to, n) => create(
				cuts.length === 2 ? line : cut(line, cuts[n], to), width, own[i].kerb, own[i].rank,
				own[i].decks.some(([from, end]) => from * scale < (cuts[n] + to) / 2 && end * scale > (cuts[n] + to) / 2)
			));

			pieces.forEach((piece, n) => {
				piece.next = pieces.slice(n + 1, n + 2);
				piece.isSmall = rank < 2;
				piece.share = density / counts[road];

				if (motorway) {
					piece.road.highway = motorway;
				}
			});
			pieces[pieces.length - 1].scooterBox = scooterBox;
			tracks.push(...pieces);

			return {first: pieces[0], last: pieces[pieces.length - 1]};
		});
		const junctions = graph.junctions.map(({x, z, hasSignals}): Junction => ({shift: (x * 7 + z * 13) % (2 * (Green + Clear)), hasSignals, axis: null, ways: []}));
		// where only one-way roads part or join, with a motorway among them, the lines on the road do not stop anybody
		const isFree = graph.junctions.map(({hasSignals}) => !hasSignals);
		const isOnHighway = graph.junctions.map(() => false);

		for (const {from, to, junction, turn} of graph.connectors) {
			isFree[junction] &&= turn === 'ahead';
			isOnHighway[junction] ||= !!(graph.lanes[from].motorway || graph.lanes[to].motorway);
		}

		const free = graph.junctions.map((_, i): FreeWay[] => isFree[i] && isOnHighway[i] ? [] : null);
		const comingIn = graph.connectors.filter(({junction}) => !free[junction]).map(({from, junction}) => ({lane: lanes[from].last, junction: junctions[junction], rank: graph.lanes[from].rank}));

		for (const {lane: {road: {points}}, junction} of [...comingIn].sort((a, b) => b.rank - a.rank)) {
			junction.axis ??= getHeading(points[points.length - 2], points[points.length - 1]);
		}

		for (const {lane, junction} of comingIn) {
			const {points} = lane.road;

			lane.phase = Math.abs(Math.cos(getHeading(points[points.length - 2], points[points.length - 1]) - junction.axis)) > Math.SQRT1_2 ? 0 : 1;
		}

		for (const [i, {from, to, junction, turn, points, givesWay = false, leaves = false}] of graph.connectors.entries()) {
			const [a, b] = [lanes[from].last, lanes[to].first];

			if (free[junction]) {
				const line = toMap(points);
				const length = getLength(line, scale);
				const way: FreeWay = {points: line, length, givesWay, leaves, all: free[junction], from: a, to: b, meetings: null};
				const change = changes[i] > 1 && changes[i] < length - 1 ? [changes[i]] : [];
				const cuts = [0, ...change, length];
				const pieces = cuts.slice(1).map((end, n): Track => {
					const isUp = !!(n === 0 && change.length > 0 ? a : b).road.isBridge && (change.length > 0 || !!a.road.isBridge);
					const piece = create(
						cuts.length === 2 ? line : cut(line, cuts[n] * scale, end * scale), Math.min(graph.lanes[from].width, graph.lanes[to].width),
						Math.min(a.road.kerb, b.road.kerb) / scale, Math.min(a.road.rank, b.road.rank), isUp
					);

					piece.free = {way, at: cuts[n]};
					piece.road.highway = a.road.highway && b.road.highway ? graph.lanes[to].motorway : undefined;
					piece.isSmall = b.isSmall;

					return piece;
				});

				pieces.forEach((piece, n) => piece.next = [pieces[n + 1] ?? b]);
				a.next.push(pieces[0]);
				free[junction].push(way);
				tracks.push(...pieces);
				continue;
			}

			const way = create(
				toMap(points), Math.min(graph.lanes[from].width, graph.lanes[to].width), Math.min(a.road.kerb, b.road.kerb) / scale,
				Math.min(a.road.rank, b.road.rank), !!(a.road.isBridge && b.road.isBridge)
			);

			way.way = {turn, junction: junctions[junction]};
			way.pace = turn === 'ahead' ? Speed : getTurnPace(way);
			way.isSmall = b.isSmall;
			way.next = [b];
			a.next.push(way);
			way.way.junction.ways.push(way);
			tracks.push(way);
		}

		return {tile, graph, scale, size: TileSize, tracks, lanes};
	}

	/** The lanes of tiles side by side, and which of them lead nowhere */
	private join(): void {
		const nets = Array.from(this.nets.values());
		const ends = new Set<Track>();

		for (const net of nets) {
			net.graph.lanes.forEach(({isCutAtEnd}, i) => {
				if (isCutAtEnd) {
					net.lanes[i].last.next = [];
				}
			});
		}

		for (const from of nets) {
			for (const to of nets) {
				const [dx, dz] = [to.tile.x - from.tile.x, to.tile.z - from.tile.z];

				// a ramp may go on in the tile across the corner
				if (from === to || Math.hypot(dx, dz) > from.size * 1.5) {
					continue;
				}

				for (const [a, b] of this.tools.joinLaneGraphs(from.graph, to.graph, [dx / from.scale, dz / from.scale])) {
					from.lanes[a].last.next = [to.lanes[b].first];
				}
			}
		}

		const tracks = nets.flatMap(net => net.tracks);

		tracks.forEach(track => track.isWayIn = track.isWayOut = false);
		this.borders = [];

		// at the border of a tile that is not there yet the road goes on, only not now
		for (const {graph, lanes, size, scale} of nets) {
			const look = (track: Track, [ax, az]: [number, number], [bx, bz]: [number, number], isEnd: boolean): void => {
				const length = Math.hypot(bx - ax, bz - az) || 1;
				const [x, z] = [bx + (bx - ax) / length * OverBorder * scale, bz + (bz - az) / length * OverBorder * scale];

				if (nets.some(({tile}) => x >= tile.x && z >= tile.z && x < tile.x + size && z < tile.z + size)) {
					return;
				}

				const beyond = this.around.getBeyond(x, z);

				this.borders.push({track, x, z, isEnd, beyond});

				if (!isEnd) {
					track.isWayIn = beyond === 'unseen';
				} else if (beyond !== 'nothing') {
					ends.add(track);
					track.isWayOut = beyond === 'unseen';
				}
			};

			graph.lanes.forEach(({isCutAtStart, isCutAtEnd}, i) => {
				const {first, last} = lanes[i];

				if (isCutAtStart) {
					look(first, first.road.points[1], first.road.points[0], false);
				}

				if (isCutAtEnd) {
					look(last, ...last.road.points.slice(-2) as [[number, number], [number, number]], true);
				}
			});
		}

		this.hasHighways = false;

		// a tunnel is not on the map: who cannot be seen drives on into it
		for (const track of tracks) {
			if (track.road.highway) {
				this.hasHighways = true;

				if (track.next.length === 0) {
					ends.add(track);
				}
			}
		}

		const left = new Map<Track, number>();

		tracks.forEach(track => {
			track.before = [];
			track.isDead = false;
			left.set(track, track.next.length);
		});
		tracks.forEach(track => track.next.forEach(next => next.before.push(track)));

		for (const track of tracks) {
			track.isForCars = !!track.road.highway;
			track.thin = track.road.highway && !track.free ? getThinness(track) : 1;
		}

		const forCars = this.hasHighways ? tracks.filter(({isForCars}) => isForCars) : [];

		for (const track of forCars) {
			for (const before of track.before) {
				if (!before.isForCars && before.next.every(({isForCars}) => isForCars)) {
					before.isForCars = true;
					forCars.push(before);
				}
			}
		}

		// Grows while it is read
		const dead = tracks.filter(track => track.next.length === 0 && !ends.has(track));

		for (const track of dead) {
			track.isDead = true;

			for (const before of track.before) {
				left.set(before, left.get(before) - 1);

				if (left.get(before) === 0) {
					dead.push(before);
				}
			}
		}
	}

	/** The first vehicles of a lane, the same ones every time */
	private fill(track: Track, scale: number, isStopped: boolean, isMountain: (x: number, z: number) => boolean | null): void {
		const isFlow = isFlowing(track);

		if (track.fresh !== null || track.way || track.isSmall && !isFlow || !this.isStraightOn(track)) {
			return;
		}

		const kept = isStopped && this.kept.get(getKey(track));

		if (kept) {
			track.vehicles = kept;
			track.fresh = kept.length;

			return;
		}

		if (track.road.highway) {
			const {vehicles} = createLane(track.road, scale, false, getSpacing('motorwaySpacing') / this.getSpacing(track));

			track.fresh = vehicles.length;
			track.vehicles = track.vehicles.length > 0 ? track.vehicles : track.isBlind && !track.isComing && !isStopped ? [] : vehicles;
			track.vehicles.forEach(vehicle => this.getState(vehicle, getCruise(track.road.highway, vehicle)));

			return;
		}

		track.isMountain ??= isMountain(...<[number, number]>[track.x, track.z].map(at => Math.round(at / MountainGrid) * MountainGrid));

		// the ground is not here yet: next time
		if (track.isMountain === null) {
			return;
		}

		const all = createLane(track.road, scale, track.isMountain, track.share).vehicles;
		const vehicles = track.isForCars ? all.filter(isForMotorway) : all;

		track.fresh = vehicles.length;
		// somebody may have driven there meanwhile
		track.vehicles = track.vehicles.length > 0 ? track.vehicles : track.isDead && !isStopped ? [] : vehicles;
	}

	/** As many drive in, out of sight, as have driven away */
	private letIn(): void {
		const isDoor = (track: Track): boolean => track.fresh !== null && !track.isDead && !isFlowing(track) &&
			(this.isHidden(track.road.points[0]) || track.isWayIn && !this.isSeenAtStart(track)) &&
			(track.isNear || track.next.some(({isNear, next}) => isNear || next[0]?.isNear));
		// only where they come into sight
		const doors = this.active.filter(isDoor);
		// the lanes out of sight that lead away do not count: whoever is there has left
		let missing = this.active.reduce((sum, track) => sum + (!isFlowing(track) && (track.isNear || isDoor(track)) ? (track.fresh ?? 0) - track.vehicles.length : 0), 0);

		for (let i = 0; i < MostNew && missing > 0 && doors.length > 0; i++) {
			const [door] = doors.splice(Math.floor(this.random() * doors.length), 1);
			const one = createVehicle(door.road.rank, door.isMountain, this.random, Math.floor(this.random() * 1000));
			const s = (one.length + StopGap) / 2;

			if (s * 2 <= door.length && (!door.isForCars || isForMotorway(one)) && door.vehicles.every(other => other.s - s >= (one.length + other.length) / 2 + StopGap)) {
				door.vehicles.push({...one, s});
				missing--;
			}
		}
	}

	/** Meters of a lane of a motorway for each vehicle */
	private getSpacing({road: {highway}, thin}: Track): number {
		return getSpacing(highway === 'main' ? 'motorwayLaneSpacing' : 'rampLaneSpacing') * thin / Math.max(0.01, this.around.highwayShare ?? 1);
	}

	/** A lane, or of the ways through a place where roads part or join one that nobody else has to be asked about */
	private isStraightOn(track: Track): boolean {
		if (!track.free) {
			return true;
		}

		const {way, at} = track.free;

		if (at > 0 || way.givesWay || way.leaves || way.from.next.find(({free}) => !free.way.leaves) !== track) {
			return false;
		}

		way.meetings ??= getMeetings(way, this.scale);

		return way.meetings.every(({kind, other}) => kind === 'part' || other.givesWay);
	}

	/** Nobody sees who drives off at the end of it */
	private isWayOff(track: Track): boolean {
		const {points} = track.road;

		return track.isWayOut || this.isHidden(points[points.length - 1]);
	}

	/** Which pieces of motorway have something to stand on, and which of them lead on */
	private lookAtHighways(): void {
		const pieces = this.active.filter(isFlowing);
		/** These, and all that lead to one of them */
		const collect = (ends: Track[]): Set<Track> => {
			const found = new Set(ends);

			// Grows while it is read
			for (const {before} of found) {
				before.filter(track => track.isActive && isFlowing(track)).forEach(track => found.add(track));
			}

			return found;
		};
		const open = collect(pieces.filter(track => track.next.length === 0 ? this.isWayOff(track) :
			track.next.some(next => !next.isActive || !isFlowing(next) && !next.isDead)));
		const coming = collect(this.borders.filter(({isEnd, beyond, track}) => isEnd && beyond === 'coming' && track.isActive && isFlowing(track)).map(({track}) => track));

		for (const track of pieces) {
			track.isOpen = this.isOpenAt(track);
			track.isBlind = !open.has(track);
			track.isComing = coming.has(track);
		}
	}

	/** One of the places in sight will do: at its ends the deck may be that of the next piece */
	private isOpenAt(track: Track): boolean {
		if (!this.around.isThere) {
			return true;
		}

		const inSight = [0.5, 0.1, 0.9].map(share => getPlaceOn(track, track.length * share, this.scale)).filter(({x, z}) => !this.isHidden([x, z]));

		return inSight.length === 0 || inSight.some(at => this.around.isThere(track, at));
	}

	/** Where a motorway comes out of what is not seen, somebody drives in as soon as there is room */
	private letOnHighway(track: Track): void {
		const {highway} = track.road;
		const isOpenStart = track.isWayIn && !this.isSeenAtStart(track);

		if (!highway || track.isBlind || !track.isOpen || track.before.some(({isActive}) => isActive) || !this.isStraightOn(track) ||
			!isOpenStart && !this.isHidden(track.road.points[0])) {
			return;
		}

		const first = getFirst(track, MostGap);
		const one = createVehicle(track.road.rank, false, this.random, Math.floor(this.random() * 1000), true, true);

		track.gap ||= this.getSpacing(track) * (0.7 + 0.6 * this.random());

		const start = one.length / 2;
		// as far behind the first as it would be had it come in just then, or at the start
		const room = Math.min(track.length - start, first.s - Math.max(track.gap, (first.length + one.length) / 2 + StopGap));
		const s = [...first.s < Infinity ? [room] : [], start].find(where => {
			const {x, z} = getPlaceOn(track, where, this.scale);

			return where >= start && where <= room && (this.isHidden([x, z]) || isOpenStart && !this.around.isSeen(x, z)) &&
				// somebody may be joining there
				!track.free?.way.meetings?.some(({other: {to, from}}) => [...to.before, ...from.next].some(way => way !== track && way.vehicles.some(vehicle => {
					const other = placeVehicle(way, vehicle, this.scale);

					return Math.hypot(other.x - x, other.z - z) < OutOfSight * 2 * this.scale;
				})));
		});

		if (s !== undefined) {
			const vehicle = {...one, s};

			track.vehicles.push(vehicle);
			this.getState(vehicle, getCruise(highway, vehicle));
			track.gap = 0;
		}
	}

	private getState(vehicle: Vehicle, speed: number = Speed): DriverState {
		if (!this.states.has(vehicle)) {
			this.states.set(vehicle, {speed, pass: null, wanted: null, waited: 0, stood: 0, crowded: null, rethought: 0, admitted: new Map()});
		}

		return this.states.get(vehicle);
	}

	/** Is the first bus length of it in the picture */
	private isSeenAtStart({road: {points}}: Track): boolean {
		const [[ax, az], [bx, bz]] = points;
		const length = Math.hypot(bx - ax, bz - az) || 1;
		const reach = Math.min(length, OutOfSight * this.scale);

		return this.around.isSeen(ax, az) || this.around.isSeen(ax + (bx - ax) / length * reach, az + (bz - az) / length * reach);
	}

	private isHidden([x, z]: [number, number]): boolean {
		return Math.hypot(x - this.sight.x, z - this.sight.z) > this.sight.reach;
	}

	private isGreen({phase, next}: Track): boolean {
		const signals = next[0]?.way?.junction;

		if (!signals?.hasSignals) {
			return true;
		}

		const time = (this.clock + signals.shift) % (2 * (Green + Clear)) - phase * (Green + Clear);

		return time >= 0 && time < Green;
	}

	/** Drives everything around. `getLevel` of a track: what is in the way there besides the traffic itself */
	public drive(seconds: number, scale: number, isOnFoot: boolean, getLevel: (isBridge: boolean) => Level): void {
		const [ground, up] = [getLevel(false), getLevel(true)];
		// what is not of this traffic: cars somebody has been in, and those on roads without lanes
		const foreign = [ground, up].map(({others}) => others.filter(({vehicle}) => !vehicle.route));
		const all: {track: Track; vehicle: Vehicle}[] = [];
		/** Who is on which way through a junction, has been let into it, or still has its tail there */
		const users = new Map<Track, User[]>();
		const use = (way: Track, vehicle: Vehicle, tail: number = -Infinity): void => {
			if (users.has(way)) {
				users.get(way).push({vehicle, tail});
			} else {
				users.set(way, [{vehicle, tail}]);
			}
		};

		const patient: Waiting[] = [];

		this.clock += seconds;

		for (const track of this.active) {
			for (const vehicle of track.vehicles) {
				// its model may have come since it was made, and says how long it is (#525)
				if (vehicle.type === 'car') {
					vehicle.length = CarKinds[vehicle.kind].length;
				}

				vehicle.route ??= {ahead: [], behind: []};

				const {pass, wanted, crowded, waited, stood} = this.getState(vehicle);

				if ((wanted || crowded) && waited > Patience) {
					patient.push({vehicle, wanted, crowded, stood});
				}

				all.push({track, vehicle});

				if (track.way) {
					use(track, vehicle, vehicle.s - vehicle.length / 2);
				} else if (pass) {
					use(pass, vehicle);
				}

				let tail = vehicle.length / 2 - vehicle.s;

				for (const behind of vehicle.route.behind as Track[]) {
					if (tail <= 0) {
						break;
					}

					if (behind.way) {
						use(behind, vehicle, behind.length - tail);
					}

					tail -= behind.length;
				}
			}
		}

		const flowing = this.hasHighways ? all.filter(({track, vehicle}) => {
			this.plan(track, vehicle, Foresight);

			return isFlowing(track) || (vehicle.route.ahead as Track[]).some(isFlowing);
		}) : [];
		const isFlow = new Set(flowing.map(({vehicle}) => vehicle));

		for (const {track, vehicle} of all) {
			if (isFlow.has(vehicle)) {
				continue;
			}

			const state = this.states.get(vehicle);
			const {person} = track.road.isBridge ? up : ground;

			this.plan(track, vehicle, Foresight);

			const others = foreign[track.road.isBridge ? 1 : 0];

			if (others.length > 0 || person && Math.hypot(person.x - track.x, person.z - track.z) < track.reach + PersonReach * scale) {
				const own = getFootprint(vehicle, placeVehicle(track, vehicle, scale));

				if (isHeldUp(own, scale, person, isOnFoot) || others.some(other => isInTheWay(own, other, scale, CrossGap))) {
					state.speed = 0;
					continue;
				}
			}

			state.wanted = state.crowded = null;

			const [free, most] = this.getFree(track, vehicle, users, use, scale, patient);

			const isGoing = state.pass !== null || state.speed > 0.5;

			state.waited = isGoing ? 0 : state.waited + seconds;
			state.stood = isGoing ? 0 : state.stood + seconds;
			state.rethought = Math.min(state.rethought, state.waited);

			state.speed = Math.min(state.speed + Pull * seconds, most, Math.sqrt(2 * Brake * Math.max(0, free)));
			this.move(track, vehicle, Math.min(state.speed * seconds, Math.max(0, free)));
		}

		if (flowing.length > 0) {
			this.driveOnHighways(flowing, seconds, scale, isOnFoot, getLevel, (track, vehicle) => this.getFree(track, vehicle, users, use, scale, patient));
		}
	}

	/** Those on motorways, and on the way there: first how fast each goes, then they move */
	private driveOnHighways(
		flowing: {track: Track; vehicle: Vehicle}[], seconds: number, scale: number, isOnFoot: boolean, getLevel: (isBridge: boolean) => Level,
		getFree: (track: Track, vehicle: Vehicle) => [number, number]
	): void {
		for (const {track, vehicle} of flowing) {
			this.plan(track, vehicle, FreeFlow.getForesight(this.states.get(vehicle).speed));
		}

		this.flow.watch(flowing, scale);

		const obstacles = this.obstacles.find(this.active.filter(isFlowing), seconds, scale, isOnFoot, getLevel);
		const levels = [getLevel(false), getLevel(true)];
		const speeds = flowing.map(({track, vehicle}) => {
			const state = this.states.get(vehicle);
			const {person, others} = levels[track.road.isBridge ? 1 : 0];
			let speed = track.isOpen ? this.flow.getSpeed(track, vehicle, seconds, scale, obstacles) : 0;

			if (!isFlowing(track) && (others.length > 0 || person)) {
				const own = getFootprint(vehicle, placeVehicle(track, vehicle, scale));

				if (isHeldUp(own, scale, person, isOnFoot) || others.some(other => !other.vehicle.route && isInTheWay(own, other, scale, CrossGap))) {
					speed = 0;
				}
			}

			state.wanted = state.crowded = null;

			// a junction with lines or lights, at the end of a ramp or before one
			if (track.way || (vehicle.route.ahead as Track[]).some(({way}) => way)) {
				const [free, most] = getFree(track, vehicle);

				speed = Math.min(speed, most, Math.sqrt(2 * Brake * Math.max(0, free)), Math.max(0, free) / Math.max(seconds, 1e-3));
			}

			const isGoing = state.pass !== null || speed > 0.5;

			state.waited = isGoing ? 0 : state.waited + seconds;
			state.stood = isGoing ? 0 : state.stood + seconds;
			state.rethought = Math.min(state.rethought, state.waited);
			state.queued = speed < Creeping ? (state.queued ?? 0) + seconds : speed < 2 * Creeping ? state.queued : 0;

			return speed;
		});

		flowing.forEach(({track, vehicle}, i) => {
			this.states.get(vehicle).speed = speeds[i];
			this.move(track, vehicle, speeds[i] * seconds);
		});
	}

	/** Chooses the way on, as far as it has to be known now */
	private plan(track: Track, vehicle: Vehicle, meters: number): void {
		const {ahead} = vehicle.route;
		let last = (ahead[ahead.length - 1] ?? track) as Track;
		let known = ahead.reduce((sum, {length}) => sum + length, track.length - vehicle.s);

		while (known < meters) {
			last = this.choose(last, vehicle);

			if (!last) {
				return;
			}

			ahead.push(last);
			known += last.length;
		}
	}

	private choose({next: all}: Track, vehicle: Vehicle): Track | null {
		// no scooters on motorways, and nothing that leads only there
		const next = this.hasHighways && !isForMotorway(vehicle) && all.some(({isForCars}) => !isForCars) ? all.filter(({isForCars}) => !isForCars) : all;
		const rules: ((to: Track) => boolean)[] = [
			(to): boolean => !to.isDead && !to.isSmall && to.way?.turn !== 'back' && isCarFor(vehicle, to),
			(to): boolean => !to.isDead && !to.isSmall && isCarFor(vehicle, to),
			(to): boolean => !to.isDead && !to.isSmall,
			(to): boolean => !to.isDead,
			(): boolean => true
		];
		const ways = next.length < 2 ? next : [...this.hasHighways ? [(to: Track): boolean => !to.isBlind && rules[0](to)] : [], ...rules]
			.map(rule => next.filter(rule)).find(some => some.length > 0);
		const weights = ways.map(({way}): number => way?.turn === 'ahead' ? AheadShare : 1);
		const exits = ways.filter(({free}) => free?.way.leaves);

		if (exits.length > 0 && exits.length < ways.length) {
			const {exitShare} = Tuning.traffic;

			ways.forEach((way, i) => weights[i] = exits.includes(way) ? exitShare / exits.length : (1 - exitShare) / (ways.length - exits.length));
		}

		let rest = this.random() * weights.reduce((sum, weight) => sum + weight, 0);

		return ways.find((_, i) => (rest -= weights[i]) < 0) ?? ways[ways.length - 1] ?? null;
	}

	/** How many meters it may drive on, and how fast for the bends ahead */
	private getFree(track: Track, vehicle: Vehicle, users: Map<Track, User[]>, use: (way: Track, vehicle: Vehicle) => void, scale: number, patient: Waiting[]): [number, number] {
		const state = this.states.get(vehicle);
		const ahead = vehicle.route.ahead as Track[];
		const half = vehicle.length / 2;
		// who comes down a ramp is faster than others here, and has to see the line from farther off
		const foresight = Math.max(Foresight, state.speed ** 2 / (2 * Brake) + 15);
		let free = Infinity;
		let most = track.road.highway ? getCruise(track.road.highway, vehicle) : track.pace;
		let last = track.road.points;
		let from = track;
		/** From the middle of the vehicle to where the piece begins */
		let start = -vehicle.s;

		for (let i = -1; i < ahead.length && start < foresight; i++) {
			const piece = i < 0 ? track : ahead[i];

			for (const other of piece.vehicles) {
				if (other !== vehicle && start + other.s > 0) {
					free = Math.min(free, start + other.s - half - other.length / 2 - StopGap);
				}
			}

			// whoever turned off the same lane is before it until their ways part
			for (const way of piece.way ? piece.before[0].next : []) {
				for (const other of way === piece ? [] : way.vehicles) {
					const room = start + other.s - half - other.length / 2 - StopGap;

					if (start + other.s > 0 && room < free && room < Near && getGap(getTail(way, other), piece.road.points) < ConflictGap * scale) {
						free = room;
					}
				}
			}

			// so is whoever comes out of another way into the same lane, and has less to go until there
			for (const way of piece.way && piece.conflicts ? piece.conflicts.keys() : []) {
				for (const other of way.next[0] === piece.next[0] ? way.vehicles : []) {
					const at = start + piece.length - way.length + other.s;

					if (at > 0) {
						free = Math.min(free, at - half - other.length / 2 - StopGap);
					}
				}
			}

			if (i >= 0 && piece.way && start > 0) {
				most = Math.min(most, Math.sqrt(piece.pace ** 2 + 2 * Brake * start));

				if (state.pass !== piece) {
					// the front stands at the line; who has already passed it waits where it is
					const line = Math.max(0, start - half - (vehicle.type === 'car' ? from.scooterBox : 0));
					const isFirst = !ahead.slice(0, i).some(({way}) => way);
					const isClose = line < state.speed ** 2 / (2 * Brake) + 1.5;

					if (isFirst && isClose && free > line && this.mayPass(from, piece, vehicle, track, users, scale, patient)) {
						state.pass = piece;
						use(piece, vehicle);
					} else {
						free = Math.min(free, line);
						break;
					}
				}
			}

			start += piece.length;
			from = piece;
			last = piece.road.points;
		}

		// at the end of what there is
		if (start < foresight) {
			free = Math.min(free, Math.max(0, start - (from.isWayOut || this.isHidden(last[last.length - 1]) ? 0 : half)));
		}

		return [free, most];
	}

	private mayPass(from: Track, way: Track, vehicle: Vehicle, track: Track, users: Map<Track, User[]>, scale: number, patient: Waiting[]): boolean {
		const state = this.states.get(vehicle);

		if (!this.isGreen(from)) {
			state.waited = 0;

			return false;
		}

		way.conflicts ??= getConflicts(way, scale);

		if (!this.hasRoomBehind(way, vehicle, track, users)) {
			state.crowded = way;

			// not with the same way again, if there is another one
			if (state.waited - state.rethought > Rethink && from.next.length > 1) {
				vehicle.route.ahead.length = vehicle.route.ahead.indexOf(way);
				// its turn is not lost by that
				state.rethought = state.waited;
			}

			return false;
		}

		state.wanted = way;

		return !Array.from(way.conflicts).some(([other, past]) => users.get(other)?.some(one => one.vehicle !== vehicle && one.tail < past)) &&
			!patient.some(({vehicle: one, wanted, crowded, stood}) => one !== vehicle && stood > state.stood &&
				(way.conflicts.has(wanted) || crowded !== null && crowded !== way && crowded.next[0] === way.next[0]));
	}

	/** Nobody stands in a junction */
	private hasRoomBehind(way: Track, vehicle: Vehicle, track: Track, users: Map<Track, User[]>): boolean {

		const others = (users.get(way) ?? []).map(user => user.vehicle).filter(one => one !== vehicle);
		const needed = [vehicle, ...others].reduce((sum, {length}) => sum + length + StopGap, 0);

		this.plan(track, vehicle, Foresight + way.length + needed);

		const ahead = vehicle.route.ahead as Track[];
		let room = 0;

		for (const piece of ahead.slice(ahead.indexOf(way) + 1)) {
			// up to the next junction; a lane too short for it has to be free
			if (piece.way) {
				return others.length === 0;
			}

			const first = Math.min(...piece.vehicles.map(({s, length}) => s - length / 2));

			if (first < piece.length) {
				return room + first >= needed;
			}

			room += piece.length;

			if (room >= needed) {
				break;
			}
		}

		return true;
	}

	private move(track: Track, vehicle: Vehicle, meters: number): void {
		const {route} = vehicle;
		const state = this.states.get(vehicle);
		let on = track;

		vehicle.s += meters;

		while (vehicle.s > on.length) {
			const next = route.ahead[0] as Track;

			if (!next) {
				vehicle.s = on.length;
				break;
			}

			route.ahead.shift();
			vehicle.s -= on.length;
			route.behind.unshift(on);

			if (on.free && on.free.way !== next.free?.way) {
				state.admitted.delete(on.free.way);
			}

			on = next;

			if (on === state.pass) {
				state.pass = null;
			}
		}

		for (let i = 0, known = 0; i < route.behind.length; i++) {
			if (known > Trail) {
				route.behind.length = i;
			}

			known += route.behind[i]?.length ?? 0;
		}

		const isGone = !on.isActive || on.next.length === 0 && vehicle.s >= on.length - 1 &&
			(on.isWayOut || this.isHidden(on.road.points[on.road.points.length - 1]));

		if (on !== track || isGone) {
			track.vehicles = track.vehicles.filter(other => other !== vehicle);

			// out of sight
			if (!isGone) {
				on.vehicles.push(vehicle);
			}
		}
	}
}

/** Where a vehicle of this traffic is */
const placeVehicle = (track: Track, vehicle: Vehicle, scale: number): ReturnType<typeof place> =>
	(vehicle.type === 'car' ? placeCar : place)(track, vehicle, scale, false);

/**
 * Who knows the road has left a lane that soon ends, and makes room where a ramp comes up (#1439). Nobody changes lanes here, so fewer
 * drive in on such a lane: with four lanes and a ramp of two onto three, as at Yuanshan, the outer one would stand still for good
 */
function getThinness(track: Track, places: number = ThinAhead): number {
	let on = track;

	// pieces of one lane, where a bridge begins
	for (let n = 0; n < 20 && on.next.length === 1 && !on.next[0].free && !on.next[0].way; n++) {
		on = on.next[0];
	}

	const way = (on.next.find(({free}) => free && !free.way.leaves) ?? on.next.find(({free}) => free))?.free.way;

	if (!way || places === 0) {
		return 1;
	}

	const joining = way.givesWay ? 0 : way.all.filter(other => other !== way && other.givesWay && other.to === way.to).length;
	const isEnding = way.givesWay && on.road.highway === 'main';

	return Math.min(MostThin, (isEnding ? ThinEnding : 1 + joining * ThinJoined) * getThinness(way.to, places - 1));
}

/** Who is first on a piece of road and those after it, and how far from its start */
function getFirst({vehicles, length, next}: Track, meters: number): {s: number; length: number} {
	if (vehicles.length > 0 || meters <= length) {
		return vehicles.reduce((least, vehicle) => vehicle.s < least.s ? vehicle : least, {s: Infinity, length: 0});
	}

	return next.map(track => getFirst(track, meters - length)).reduce((least, one) => (
		one.s + length < least.s ? {s: one.s + length, length: one.length} : least
	), {s: Infinity, length: 0});
}

/** Would it go on a motorway (#1438) */
const isForMotorway = ({type, kind}: Vehicle): boolean => type === 'car' && isForHighway(kind);

/** The middle of a lane after so many meters */
const getPlaceOn = (track: Track, s: number, scale: number): Placed => place(track, {
	type: 'car', kind: 0, paint: 0, rider: 0, length: 0, s, forward: true, left: false, askew: 0
}, scale, false);

const getKey = ({road: {points}}: Track): string => `${points[0].join()} ${points[points.length - 1].join()}`;

/** The line from the rear of a vehicle to its middle, on the way it is on */
function getTail({road: {points}, length}: Track, {s, length: size}: Vehicle): [number, number][] {
	const total = getLength(points, 1) / length;

	return cut(points, Math.max(0, s - size / 2) * total, Math.max(0.1, s) * total);
}

/** Does any piece of it come this near to the place */
const isWithin = ({road: {points}}: Track, x: number, z: number, reach: number): boolean => points.some(([px, pz], i) => {
	const [qx, qz] = points[i - 1] ?? [px, pz];

	// a long straight piece has no point near its middle
	return Math.hypot((px + qx) / 2 - x, (pz + qz) / 2 - z) < reach + Math.hypot(px - qx, pz - qz) / 2;
});

/** m/s: a wide bend, as on a junction of sixty metres, is driven faster than one round the corner of a house (#1460) */
function getTurnPace({road: {points}, length}: Track): number {
	const last = points.length - 1;
	const turned = Math.abs(getHeading(points[0], points[1]) - getHeading(points[last - 1], points[last])) % (2 * Math.PI);
	const angle = Math.max(0.1, Math.min(turned, 2 * Math.PI - turned));

	return Math.min(Speed, Math.max(TurnSpeed, Math.sqrt(TurnPull * length / angle)));
}

/** All ways through its junction that begin on another lane and come too near to it, and from where on they have passed it */
function getConflicts(way: Track, scale: number): Map<Track, number> {
	const turn = ({road: {points}}: Track): number => getHeading(points[0], points[points.length - 1]);
	const conflicts = new Map<Track, number>();

	for (const other of way.way.junction.ways) {
		// two that go straight on past each other are as near as their lanes are, also on an alley of three meters
		const isPassing = way.way.turn === 'ahead' && other.way.turn === 'ahead' && Math.cos(turn(way) - turn(other)) < -0.8;
		const gap = isPassing ? Math.min(ConflictGap * scale, way.road.half * 1.8, other.road.half * 1.8) : ConflictGap * scale;

		if (other.before[0] !== way.before[0] && getGap(way.road.points, other.road.points) < gap) {
			conflicts.set(other, other.next[0] === way.next[0] ? other.length - way.length + StopGap : getPast(other, way, gap));
		}
	}

	return conflicts;
}

/** Metres along a way from which on it is no longer near to the other one */
function getPast({road: {points}, length}: Track, other: Track, gap: number): number {
	const total = getLength(points, 1);
	let past = length;

	while (past > 1 && getGap(cut(points, (past - 1) / length * total, past / length * total), other.road.points) >= gap) {
		past--;
	}

	return past;
}
