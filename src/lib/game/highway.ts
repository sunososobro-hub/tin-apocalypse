// Traffic on motorways and their ramps (#1438). They are not in the lane graph yet, so a vehicle goes along the pieces of road
// that lie end to end, over the borders of the tiles too. It does not turn off or change lanes: that comes with #1439, which can
// take `getCruise` and `getSafeSpeed` from here. Pure numbers: no drawing. What one tunes is `tuning.traffic` of config.json
// 自己寫 traffic：partmoor 沒有車流零件，這裡接的是這款遊戲的車種、撞車和上車
import {CarKinds} from './cars';
import {Footprint, isSameWay} from './footprint';
import type {Level} from './laneTraffic';
import {createLane, createVehicle, getSpacing, Lane, place, Placed, RoadLine, StopGap, Vehicle} from './traffic';
import {Tuning} from './tuning';

/** A tile, in map units: its corner and its roads */
export interface HighwayTile {
	/** Asked once for each tile */
	getRoads: () => readonly RoadLine[];
	x: number;
	z: number;
	size: number;
}

/** A piece of carriageway within one tile, driven the way its points go. Lengths in meters */
export interface Stretch extends Lane {
	/** Where its traffic drives, to the right of the middle of the road */
	aside: number;
	/** The pieces that lie end to end with it */
	next: Stretch | null;
	before: Stretch | null;
	/** Where it stands clear of the roads that meet it: from and to. Only an end that leads nowhere is not clear */
	clear: [number, number];
	/** What is ahead and behind, the nearest first, for the axles of long vehicles */
	route: {ahead: Stretch[]; behind: Stretch[]};
	/** It goes on in the next tile: at its start, at its end */
	isCut: [boolean, boolean];
	/** Nobody sees what comes and goes there */
	isEndHidden: boolean;
	/** Map units: what it lies within */
	box: Box;
	isActive: boolean;
	isFilled: boolean;
	/** False: its deck or its ground is not here yet, and one would see them drive into nothing */
	isOpen: boolean;
	/** Meters from the next one that comes in to the one before it, 0 until it is drawn */
	gap: number;
}

type Box = [minX: number, minZ: number, maxX: number, maxZ: number];
type Boxed = RoadLine & {box: Box};

/** In the way on a piece of road */
interface Obstacle {
	/** Meters along it, and to the right of its middle */
	s: number;
	aside: number;
	/** Half of it along the road and half across, meters */
	long: number;
	wide: number;
	/** m/s along the road */
	speed: number;
}

/** Widths of a lane on the map, meters */
const LaneWidth = 3;
/** Meters: two ends that are no farther apart are one place */
const Touch = 1;
/** From this length on it is one of the big ones, meters */
const BigLength = 6;
/** Of their speed, each one goes up to so much faster or slower than the others */
const Spread = 0.05;
/** m/s² */
const Pull = 2;
/** So much of the full brake is used where one knows beforehand, for a slower road */
const Gently = 0.4;
/** Meters to the side for each meter driven */
const Drift = 0.04;
/** Meters beyond what is seen. The traffic there is real, so that it comes into sight as it was */
export const HighwayMargin = 150;
/** Beyond what one sees nobody sees a vehicle come or go: a coach, and a second of driving */
const OutOfSight = 32;
/** Meters: the most that is left free where a ramp runs beside the road it leaves or meets */
const MostBeside = 150;
/** Meters a vehicle is clear of the edge of another road */
const Beside = 1.3;
/** Meters to the side of the middle of a vehicle where it stops for somebody */
const PersonRoom = 2;
/** Who walks up to one that hardly moves can get in: m/s, and meters to the side */
const Crawl = 2;
const HoldAside = 3;
/** Meters behind it that are kept in `route`: the last axle of a coach */
const Trail = 14;

const getLength = (points: [number, number][], scale: number): number => points.reduce(
	(sum, [x, z], i) => i === 0 ? 0 : sum + Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) / scale, 0
);

/** m/s that this one goes on a road like that when nobody is in its way. 0 is not a motorway */
export function getCruise(highway: RoadLine['highway'], {type, kind, rider}: Vehicle): number {
	const {motorwaySpeed, rampSpeed, heavyPace} = Tuning.traffic;
	const own = 1 + (rider * 0.618 % 1 * 2 - 1) * Spread;

	return (highway === 'main' ? motorwaySpeed : highway === 'ramp' ? rampSpeed : 0) *
		own * (type === 'car' && CarKinds[kind].length >= BigLength ? heavyPace : 1);
}

/**
 * The most one may go and still stop behind whoever is ahead, should that one brake as hard as it can
 * @param room to where one would stop, meters
 * @param ahead speed of the one ahead, 0 for what stands there
 */
export function getSafeSpeed(room: number, ahead: number): number {
	const {motorwayBrake: brake, motorwayGap: wait} = Tuning.traffic;

	return Math.max(0, brake * (Math.sqrt(wait * wait + (2 * Math.max(0, room) + ahead * ahead / brake) / brake) - wait));
}

/** How far ahead one has to look at that speed, meters */
const getForesight = (speed: number): number => speed * speed / (2 * Tuning.traffic.motorwayBrake) + speed * (Tuning.traffic.motorwayGap + 1) + 20;

/** In the middle of a lane: of three and more the second from the right, whose place hardly changes where one is added or ends */
function getAside(width: number, oneway: boolean): number {
	const own = oneway ? width : width / 2;
	const lanes = Math.max(1, Math.round(own / LaneWidth));

	return (width - own) / 2 + own / 2 - (lanes > 2 ? 1.5 : 0.5) * own / lanes;
}

/** The pieces of a line within a square: the ends of the lines of a tile reach over its border */
export function clipLine(points: [number, number][], x: number, z: number, size: number): [number, number][][] {
	const pieces: [number, number][][] = [];
	let last: [number, number][] = null;

	for (let i = 1; i < points.length; i++) {
		const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
		const [dx, dz] = [bx - ax, bz - az];
		let [from, to] = [0, 1];

		for (const [start, way, low] of [[ax, dx, x], [az, dz, z]]) {
			if (way === 0) {
				to = start < low || start > low + size ? -1 : to;
			} else {
				const [a, b] = [(low - start) / way, (low + size - start) / way];

				from = Math.max(from, Math.min(a, b));
				to = Math.min(to, Math.max(a, b));
			}
		}

		if (from >= to) {
			last = null;
			continue;
		}

		const at = (t: number): [number, number] => t === 0 ? [ax, az] : t === 1 ? [bx, bz] : [ax + dx * t, az + dz * t];

		if (!last || from > 0) {
			last = [at(from)];
			pieces.push(last);
		}

		last.push(at(to));
		last = to < 1 ? null : last;
	}

	return pieces;
}

const getWay = ([ax, az]: [number, number], [bx, bz]: [number, number]): [number, number] => {
	const length = Math.hypot(bx - ax, bz - az) || 1;

	return [(bx - ax) / length, (bz - az) / length];
};

function getBox(points: [number, number][]): Box {
	const [xs, zs] = [points.map(([x]) => x), points.map(([, z]) => z)];

	return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

const isInBox = ([minX, minZ, maxX, maxZ]: Box, x: number, z: number, margin: number): boolean => (
	x > minX - margin && z > minZ - margin && x < maxX + margin && z < maxZ + margin
);

/**
 * The nearest place of a line to a point, map units: how far along, how far to the right, how far off, and which way the line goes there.
 * Asked for everybody around in every frame: nothing is made on the way
 */
function project(points: [number, number][], x: number, z: number): {along: number; aside: number; off: number; dx: number; dz: number} {
	let [nearest, before, at, along] = [Infinity, 0, 1, 0];

	for (let i = 1, sum = 0; i < points.length; i++) {
		const ax = points[i - 1][0];
		const az = points[i - 1][1];
		const wx = points[i][0] - ax;
		const wz = points[i][1] - az;
		const square = wx * wx + wz * wz;

		if (square > 0) {
			const length = Math.sqrt(square);
			const t = Math.max(0, Math.min(1, ((x - ax) * wx + (z - az) * wz) / square));
			const ox = ax + wx * t - x;
			const oz = az + wz * t - z;
			const off = ox * ox + oz * oz;

			if (off < nearest) {
				nearest = off;
				at = i;
				before = sum;
				along = length * t;
			}

			sum += length;
		}
	}

	const [ax, az] = points[at - 1];
	const [dx, dz] = getWay(points[at - 1], points[at]);

	return {along: before + along, aside: (z - az) * dx - (x - ax) * dz, off: Math.sqrt(nearest), dx, dz};
}

export default class HighwayTraffic {
	/** Of every tile there has been: what somebody took from there is gone */
	private readonly tiles: Map<string, {stretches: Stretch[]; roads: readonly Boxed[]}> = new Map();
	private loaded: string = '';
	private all: Stretch[] = [];
	private active: Stretch[] = [];
	private sight: {x: number; z: number; reach: number; isSeen: (x: number, z: number) => boolean} = {x: 0, z: 0, reach: 0, isSeen: () => true};
	/** What one sees, with its vehicles */
	public near: Stretch[] = [];
	private readonly speeds: WeakMap<Vehicle, number> = new WeakMap();
	/** Where everybody else was in the last frame, for how fast they go */
	private seen: Map<Vehicle, {x: number; z: number}> = new Map();

	public constructor(private readonly random: () => number = Math.random) {
	}

	/**
	 * Once a second: the motorways around a place
	 * @param tiles those the place is near to, `HighwayMargin` beyond `reach` too
	 * @param reach of what is seen, map units
	 * @param isStopped for good: nobody drives in any more
	 * @param isSeen is the place in the picture. Tiles are only loaded where the camera looks: behind its back roads end at their border
	 * @param isThere can something stand there: is the deck of the bridge here, or the ground. Asked for places in sight only
	 */
	public look(
		tiles: readonly HighwayTile[], x: number, z: number, reach: number, scale: number, isStopped: boolean,
		isThere: (lane: Lane, at: Placed) => boolean, isSeen: (x: number, z: number) => boolean = (): boolean => true
	): void {
		this.sight = {x, z, reach: reach + OutOfSight * scale, isSeen};
		this.setTiles(tiles, scale);

		const wide = reach + HighwayMargin * scale;

		this.active = [];
		this.near = [];

		for (const stretch of this.all) {
			const off = isInBox(stretch.box, x, z, wide) ? project(stretch.road.points, x, z).off : Infinity;

			stretch.isActive = off < wide;

			if (stretch.isActive) {
				this.active.push(stretch);
				stretch.isOpen = this.isOpenAt(stretch, scale, isThere);

				if (off < reach) {
					this.near.push(stretch);
				}
			} else if (stretch.isFilled && !isStopped) {
				stretch.vehicles = [];
				stretch.isFilled = false;
			}
		}

		this.lookAtEnds();

		for (const stretch of this.active) {
			this.fill(stretch, scale);

			if (!isStopped) {
				this.letIn(stretch, scale);
			}
		}
	}

	private isHidden({x, z}: {x: number; z: number}): boolean {
		return Math.hypot(x - this.sight.x, z - this.sight.z) > this.sight.reach;
	}

	/** The camera turns: once in every frame */
	private lookAtEnds(): void {
		for (const stretch of this.active) {
			if (!stretch.next?.isActive) {
				const [x, z] = stretch.road.points[stretch.road.points.length - 1];

				stretch.isEndHidden = this.isHidden({x, z}) || !stretch.next && stretch.isCut[1] && !this.sight.isSeen(x, z);
			}
		}
	}

	/** One of the places in sight will do: at its ends the deck may be that of the next piece */
	private isOpenAt(stretch: Stretch, scale: number, isThere: (lane: Lane, at: Placed) => boolean): boolean {
		const inSight = [0.5, 0.1, 0.9].map(share => at(stretch, stretch.length * share, scale)).filter(one => !this.isHidden(one));

		return inSight.length === 0 || inSight.some(one => isThere(stretch, one));
	}

	private setTiles(tiles: readonly HighwayTile[], scale: number): void {
		const keys = tiles.map(({x, z}) => `${x} ${z}`);

		if (this.loaded === keys.join()) {
			return;
		}

		this.loaded = keys.join();
		tiles.forEach((tile, i) => {
			if (!this.tiles.has(keys[i])) {
				const roads = tile.getRoads();
				const stretches = createStretches(roads, tile, scale);

				// the others are only asked about by the ramps that meet them
				this.tiles.set(keys[i], {stretches, roads: stretches.length > 0 ? roads.map(road => ({...road, box: getBox(road.points)})) : []});
			}
		});

		for (const stretch of this.all) {
			stretch.isActive = false;
		}

		const now = new Set(tiles.flatMap((_, i) => this.tiles.get(keys[i])?.stretches ?? []));

		// of a tile that is gone: what drives there is gone with it
		for (const stretch of this.all.filter(one => !now.has(one))) {
			stretch.next = stretch.before = null;
		}

		this.all = Array.from(now);
		this.join(tiles.flatMap((_, i) => this.tiles.get(keys[i])?.roads ?? []), scale);
	}

	/** Which pieces lie end to end: each end goes on into one other at the most */
	private join(roads: readonly Boxed[], scale: number): void {
		for (const stretch of this.all) {
			stretch.next = stretch.before = null;
		}

		// a road goes on as what it is. A ramp becomes the road itself only where nothing else does
		for (const isSame of [true, false]) {
			const pairs: {from: Stretch; to: Stretch; bend: number}[] = [];
			const starts = this.all.filter(({before}) => !before);

			for (const from of this.all) {
				if (from.next) {
					continue;
				}

				const {points, highway} = from.road;
				const end = points[points.length - 1];
				const [dx, dz] = getWay(points[points.length - 2], end);

				for (const to of starts) {
					const [start, second] = to.road.points;

					if (to !== from && (to.road.highway === highway) === isSame && Math.hypot(start[0] - end[0], start[1] - end[1]) < Touch * scale) {
						const way = getWay(start, second);
						const bend = 1 - way[0] * dx - way[1] * dz;

						if (bend < 0.5) {
							pairs.push({from, to, bend});
						}
					}
				}
			}

			for (const {from, to} of pairs.sort((a, b) => a.bend - b.bend)) {
				if (!from.next && !to.before) {
					from.next = to;
					to.before = from;
				}
			}
		}

		for (const stretch of this.all) {
			const collect = (way: 'next' | 'before', meters: number): Stretch[] => {
				const found: Stretch[] = [];

				for (let one = stretch[way], sum = 0; one && sum < meters && !found.includes(one); one = one[way]) {
					found.push(one);
					sum += one.length;
				}

				return found;
			};

			stretch.route = {ahead: collect('next', Trail), behind: collect('before', Trail)};
			stretch.vehicles.forEach(vehicle => vehicle.route = stretch.route);
			stretch.clear = [
				stretch.before ? 0 : getClear(stretch, roads, scale, false), stretch.next ? stretch.length : stretch.length - getClear(stretch, roads, scale, true)
			];
		}
	}

	/** The first vehicles of a piece of road, the same ones every time */
	private fill(stretch: Stretch, scale: number): void {
		if (stretch.isFilled) {
			return;
		}

		stretch.isFilled = true;

		// somebody may have driven there meanwhile
		const there = [stretch, ...stretch.route.ahead, ...stretch.route.behind].flatMap(one => one.vehicles.map(vehicle => ({
			vehicle, s: vehicle.s + (one === stretch ? 0 : getStart(stretch, one))
		})));

		for (const vehicle of createLane(stretch.road, scale, false, 1).vehicles) {
			const half = vehicle.length / 2;

			if (vehicle.s - half >= stretch.clear[0] && vehicle.s + half <= stretch.clear[1] &&
				there.every(one => Math.abs(one.s - vehicle.s) >= half + one.vehicle.length / 2 + StopGap)) {
				vehicle.aside = stretch.aside;
				vehicle.route = stretch.route;
				stretch.vehicles.push(vehicle);
				this.speeds.set(vehicle, getCruise(stretch.road.highway, vehicle));
			}
		}
	}

	/** It ends before one's eyes: whoever drove in would only join those who wait there */
	private isBlind(stretch: Stretch): boolean {
		let last = stretch;

		while (last.next?.isActive && last.next !== stretch) {
			last = last.next;
		}

		return last.next !== stretch && !last.isEndHidden;
	}

	/** Where a road comes out of what is not seen, somebody drives in as soon as there is room */
	private letIn(stretch: Stretch, scale: number): void {
		if (stretch.before?.isActive || !stretch.isOpen || this.isBlind(stretch)) {
			return;
		}

		const first = stretch.vehicles.reduce((least, vehicle) => vehicle.s < least.s ? vehicle : least, {s: Infinity, length: 0});
		const one = createVehicle(stretch.road.rank, false, this.random, Math.floor(this.random() * 1000), true, true);

		stretch.gap ||= getSpacing('motorwaySpacing') * (0.7 + 0.6 * this.random());

		const start = stretch.clear[0] + one.length / 2;
		// as far behind the first as it would be had it come in just then, or at the start
		const room = Math.min(stretch.clear[1] - one.length / 2, first.s - Math.max(stretch.gap, (first.length + one.length) / 2 + StopGap));
		const isFree = (where: number): boolean => {
			const place = at(stretch, where, scale);

			return this.isHidden(place) || !stretch.before && stretch.isCut[0] && !this.sight.isSeen(place.x, place.z);
		};
		const s = [...first.s < Infinity ? [room] : [], start].find(where => where >= start && where <= room && isFree(where));

		if (s !== undefined) {
			const vehicle = {...one, s, aside: stretch.aside, route: stretch.route};

			stretch.vehicles.push(vehicle);
			this.speeds.set(vehicle, getCruise(stretch.road.highway, vehicle));
			stretch.gap = 0;
		}
	}

	/** Drives everything around. `getLevel` of a road: what is in the way there besides this traffic */
	public drive(seconds: number, scale: number, isOnFoot: boolean, getLevel: (isBridge: boolean) => Level): void {
		this.lookAtEnds();

		const obstacles = this.findObstacles(seconds, scale, isOnFoot, getLevel);
		const all = this.active.flatMap(stretch => stretch.vehicles
			.sort((a, b) => b.s - a.s).map((vehicle, i): [Stretch, Vehicle, Vehicle | null] => [stretch, vehicle, stretch.vehicles[i - 1] ?? null]));

		// first where everybody is, then they move
		const moves = all.map(([stretch, vehicle, before]): number => {
			// its model may have come since it was made, and says how long it is (#525)
			vehicle.length = CarKinds[vehicle.kind].length;
			vehicle.route = stretch.route;
			vehicle.aside ??= stretch.aside;

			const speed = this.speeds.get(vehicle) ?? getCruise(stretch.road.highway, vehicle);

			if (!stretch.isOpen) {
				return 0;
			}

			const [most, room] = this.getMost(stretch, vehicle, before, speed, obstacles);

			return Math.max(0, Math.min(speed + Pull * seconds, most, room / Math.max(seconds, 1e-3)));
		});

		all.forEach(([stretch, vehicle], i) => {
			this.speeds.set(vehicle, moves[i]);
			this.move(stretch, vehicle, moves[i] * seconds);
		});
	}

	/** What is of no traffic, on which piece of road it is and where. What keeps to lanes of its own does not come here (#1439) */
	private findObstacles(
		seconds: number, scale: number, isOnFoot: boolean, getLevel: (isBridge: boolean) => Level
	): Map<Stretch, {persons: Obstacle[]; others: Obstacle[]}> {
		const found = new Map<Stretch, {persons: Obstacle[]; others: Obstacle[]}>();
		const seen: HighwayTraffic['seen'] = new Map();

		for (const isBridge of [false, true]) {
			const stretches = this.active.filter(({road}) => !!road.isBridge === isBridge);

			if (stretches.length === 0) {
				continue;
			}

			const {person, others} = getLevel(isBridge);
			const add = (x: number, z: number, body: Footprint | null, moved: [number, number]): void => {
				for (const stretch of stretches) {
					const margin = stretch.road.half + 3 * scale;

					if (!isInBox(stretch.box, x, z, margin)) {
						continue;
					}

					const {along, aside, off, dx, dz} = project(stretch.road.points, x, z);

					// beside its end it is on the next one
					if (off > margin || off > Math.abs(aside) + scale) {
						continue;
					}

					const heading = Math.atan2(dx, dz);

					// what drives the other way or across is on a road of its own
					if (body && !isSameWay(body, {...body, heading}) && Math.hypot(...moved) > 1) {
						continue;
					}

					const [cos, sin] = body ? [Math.abs(Math.cos(body.heading - heading)), Math.abs(Math.sin(body.heading - heading))] : [1, 0];

					if (!found.has(stretch)) {
						found.set(stretch, {persons: [], others: []});
					}

					found.get(stretch)[body ? 'others' : 'persons'].push({
						s: along / scale, aside: aside / scale,
						long: body ? (body.length * cos + body.width * sin) / 2 : 0,
						wide: body ? (body.length * sin + body.width * cos) / 2 : 0,
						speed: Math.max(0, moved[0] * dx + moved[1] * dz)
					});
				}
			};

			// whoever drives is one of the others
			if (person && isOnFoot) {
				add(person.x, person.z, null, [0, 0]);
			}

			for (const other of others) {
				if (!other.vehicle.route) {
					const last = this.seen.get(other.vehicle);

					seen.set(other.vehicle, {x: other.x, z: other.z});
					add(other.x, other.z, other, last && seconds > 0 ? [(other.x - last.x) / scale / seconds, (other.z - last.z) / scale / seconds] : [0, 0]);
				}
			}
		}

		this.seen = seen;

		return found;
	}

	/** How fast it may go, and how many meters it has in front of it at the most */
	private getMost(
		stretch: Stretch, vehicle: Vehicle, before: Vehicle | null, speed: number,
		obstacles: Map<Stretch, {persons: Obstacle[]; others: Obstacle[]}>
	): [number, number] {
		const half = vehicle.length / 2;
		const wide = CarKinds[vehicle.kind].width / 2;
		const foresight = getForesight(speed);
		let most = getCruise(stretch.road.highway, vehicle);
		let room = Infinity;
		const stopFor = (meters: number, ahead: number = 0): void => {
			most = Math.min(most, getSafeSpeed(meters, ahead));
			room = Math.min(room, Math.max(0, meters));
		};

		if (before) {
			stopFor(before.s - vehicle.s - half - before.length / 2 - StopGap, this.speeds.get(before) ?? 0);
		}

		/** From the middle of the vehicle to where the piece begins */
		let start = -vehicle.s;

		for (let on = stretch, isLed = !!before; ; on = on.next) {
			if (on !== stretch) {
				if (!on.isOpen) {
					stopFor(start - half);
					break;
				}

				most = Math.min(most, Math.sqrt(getCruise(on.road.highway, vehicle) ** 2 + 2 * Gently * Tuning.traffic.motorwayBrake * Math.max(0, start)));

				if (!isLed && on.vehicles.length > 0) {
					const last = on.vehicles.reduce((least, one) => one.s < least.s ? one : least);

					stopFor(start + last.s - half - last.length / 2 - StopGap, this.speeds.get(last) ?? 0);
					isLed = true;
				}
			}

			for (const {s, aside} of obstacles.get(on)?.persons ?? []) {
				const [ahead, off] = [start + s, Math.abs(aside - vehicle.aside)];

				if (ahead > 0 && off < PersonRoom) {
					stopFor(ahead - half - StopGap);
				} else if (speed < Crawl && Math.abs(ahead) < half + 1 && off < HoldAside) {
					// somebody walking up to its side: it waits, to be got into (#309)
					stopFor(0);
				}
			}

			for (const {s, aside, long, wide: other, speed: theirs} of obstacles.get(on)?.others ?? []) {
				if (start + s > 0 && Math.abs(aside - vehicle.aside) < wide + other + 0.2) {
					stopFor(start + s - half - long - StopGap, theirs);
				}
			}

			start += on.length;

			if (!on.next?.isActive) {
				// it leads nowhere, or to what has not come yet. Who is out of sight drives on and is gone
				if (!on.isEndHidden) {
					stopFor(start - (on.length - on.clear[1]) - half);
				}

				break;
			}

			if (start > foresight || on.next === stretch) {
				break;
			}
		}

		return [most, room];
	}

	private move(stretch: Stretch, vehicle: Vehicle, meters: number): void {
		let on = stretch;

		vehicle.s += meters;
		vehicle.aside += Math.max(-Drift * meters, Math.min(Drift * meters, stretch.aside - vehicle.aside));

		while (vehicle.s > on.length && on.next?.isActive) {
			vehicle.s -= on.length;
			on = on.next;
		}

		const isGone = vehicle.s > on.length;

		if (on !== stretch || isGone) {
			stretch.vehicles = stretch.vehicles.filter(other => other !== vehicle);

			if (!isGone) {
				vehicle.route = on.route;
				on.vehicles.push(vehicle);
			}
		}
	}
}

/** Where the middle of its traffic is after so many meters */
const at = (stretch: Stretch, s: number, scale: number): Placed => place(stretch, {
	type: 'car', kind: 0, paint: 0, rider: 0, length: 0, s, forward: true, left: false, askew: 0, aside: stretch.aside
}, scale, false);

/** Meters from the start of one piece to that of another on its route */
function getStart(stretch: Stretch, other: Stretch): number {
	const {ahead, behind} = stretch.route;
	const i = ahead.indexOf(other);

	return i >= 0 ? ahead.slice(0, i).reduce((sum, {length}) => sum + length, stretch.length) :
		-behind.slice(0, behind.indexOf(other) + 1).reduce((sum, {length}) => sum + length, 0);
}

function createStretches(roads: readonly RoadLine[], {x, z, size}: HighwayTile, scale: number): Stretch[] {
	const isOnBorder = ([px, pz]: [number, number]): boolean => (
		[px - x, x + size - px, pz - z, z + size - pz].some(off => Math.abs(off) < 0.05)
	);

	return roads.filter(({highway}) => highway).flatMap(road => {
		const ways = road.oneway ? [road.points] : [road.points, [...road.points].reverse()];

		return ways.flatMap(points => clipLine(points, x, z, size)).map((points): Stretch => {
			const length = getLength(points, scale);

			return {
				road: {...road, points, oneway: true}, length, vehicles: [], aside: getAside(road.half * 2 / scale, road.oneway),
				next: null, before: null, clear: [0, length], route: {ahead: [], behind: []},
				isCut: [isOnBorder(points[0]), isOnBorder(points[points.length - 1])], isEndHidden: false, box: getBox(points),
				isActive: false, isFilled: false, isOpen: true, gap: 0
			};
		});
	});
}

/** How many meters at an end of it lie on the roads it meets there */
function getClear(stretch: Stretch, roads: readonly Boxed[], scale: number, isEnd: boolean): number {
	const {points} = stretch.road;
	const [x, z] = points[isEnd ? points.length - 1 : 0];
	const getPlace = (meters: number): Placed => at(stretch, isEnd ? stretch.length - meters : meters, scale);
	const inside = points[isEnd ? points.length - 2 : 1];
	const met = roads.filter(road => {
		if (!isInBox(road.box, x, z, Touch * scale) || project(road.points, x, z).off > Touch * scale) {
			return false;
		}

		// itself, as the map has it, and what it is on the other side of the border
		const [dx, dz] = getWay([x, z], inside);
		const probe = project(road.points, x + dx * scale * 2, z + dz * scale * 2);
		const beyond = project(road.points, points[points.length >> 1][0], points[points.length >> 1][1]);

		return !(road.highway === stretch.road.highway && road.half === stretch.road.half && probe.off < 0.02 * scale && beyond.off < 0.02 * scale);
	});
	const most = Math.min(MostBeside, stretch.length);
	let meters = 0;

	while (met.length > 0 && meters < most) {
		const one = getPlace(meters);

		if (met.every(road => project(road.points, one.x, one.z).off > road.half + Beside * scale)) {
			break;
		}

		meters += 2;
	}

	return Math.min(meters, stretch.length);
}
