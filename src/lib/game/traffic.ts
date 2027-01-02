// Roads as the page knows them and what drives on them (#24). Pure numbers: no drawing. Every number here is 估, a guess.
import {CarKinds, getAxleReach, pickCarKind, RoadRank} from './cars';
import {Footprint, isInTheWay, ScooterWidth} from './footprint';
import {Tuning} from './tuning';

/** Cars keep off footways, service lanes and tracks */
export const CarRoads = [
	'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
	'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street'
];

export type Highway = 'main' | 'ramp';

export const getHighway = (roadClass: string): Highway | undefined => (
	roadClass === 'motorway' ? 'main' : roadClass === 'motorway_link' ? 'ramp' : undefined
);

export interface RoadLine {
	/** x, z of the middle of the road, map units */
	points: [number, number][];
	/** Half the width of the carriageway, map units */
	half: number;
	oneway: boolean;
	/** Up on a deck (#686) */
	isBridge?: boolean;
	/** Cars keep to its lanes and turn at its junctions, see laneTraffic.ts (#1324) */
	hasLanes?: boolean;
	/** A motorway, or one of its ramps: what drives there and how fast is its own, see highway.ts (#1438) */
	highway?: Highway;
	/** Where `points` are the middle of one lane: how far the kerb on its right is, map units */
	kerb?: number;
	rank: RoadRank;
}

/** Flat numbers to hand over from the worker: points, half, oneway (1), bridge (2), lanes (4), motorway (8) and ramp (16), rank, then x and z of every point, road after road */
export function packRoads(roads: RoadLine[]): Float32Array {
	return new Float32Array(roads.flatMap(({points, half, oneway, rank, isBridge, hasLanes, highway}) => [
		points.length, half, (oneway ? 1 : 0) + (isBridge ? 2 : 0) + (hasLanes ? 4 : 0) + (highway === 'main' ? 8 : highway === 'ramp' ? 16 : 0), rank,
		...points.flat()
	]));
}

export function unpackRoads(data: Float32Array, offsetX: number = 0, offsetZ: number = 0): RoadLine[] {
	const roads: RoadLine[] = [];

	for (let i = 0; i < data.length;) {
		const count = data[i];
		const points = Array.from({length: count}, (_, p): [number, number] => (
			[data[i + 4 + p * 2] + offsetX, data[i + 5 + p * 2] + offsetZ]
		));
		const flags = data[i + 2];
		roads.push({
			points, half: data[i + 1], oneway: (flags & 1) > 0, rank: data[i + 3],
			...((flags & 2) > 0 && {isBridge: true}), ...((flags & 4) > 0 && {hasLanes: true}),
			...((flags & 24) > 0 && {highway: (flags & 8) > 0 ? 'main' as const : 'ramp' as const})
		});
		i += 4 + count * 2;
	}

	return roads;
}

/** True on the carriageway: people do not stroll there. Below a bridge they do */
export function isOnRoad(roads: RoadLine[], x: number, z: number): boolean {
	return roads.some(({points, half, isBridge}) => !isBridge && points.some(([bx, bz], i) => {
		if (i === 0) {
			return false;
		}

		const [ax, az] = points[i - 1];
		const [dx, dz] = [bx - ax, bz - az];
		const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));

		return Math.hypot(ax + dx * t - x, az + dz * t - z) < half;
	}));
}

export const ScooterKinds = 6;
/** Fairings of the motorcycles, sRGB (#1335). The first is as the library has it */
export const MotoPaints = [0x62686e, 0x1c448f, 0x191b1e, 0xd9dad8, 0x8a7f6c, 0x24502f];
/** The stripes of all of them: farther off they are in the picture of the model and cannot be painted over */
export const MotoAccent = 0xc14a19;
/** 估：公尺每秒 */
export const Speed = 8;
/** 車頭前面這麼近有人或車就停，公尺 */
export const StopGap = 3;
const ScooterLength = 1.9;
const MotoLength = 2.1;
/** 估：和別條路線上的車至少留這麼多，公尺 */
export const CrossGap = 1;
/** 估：走到車旁這麼近（離車中線，公尺），車就停下來等 */
const HoldAside = 3;
/** 爆發後還留在路邊的車佔幾成 */
const LeftShare = 0.4;

export interface Vehicle {
	/** A `moto` is a motorcycle (#1335) */
	type: 'car' | 'scooter' | 'moto';
	/** A car: which of `CarKinds`. A scooter: one of `ScooterKinds`. A motorcycle: which of `MotoPaints`, going round */
	kind: number;
	/** Of a car: which of the paints of its kind */
	paint: number;
	/** Whoever is on the scooter: a number, the same person as long as the road is loaded. Of the player's car: its number */
	rider: number;
	/** Meters */
	length: number;
	/** Metres run along its lane */
	s: number;
	forward: boolean;
	/** Stays at the kerb after the outbreak, askew by this much */
	left: boolean;
	askew: number;
	/** Would stand in another one: not shown, not to be got into (#541) */
	hidden?: boolean;
	/** On a motorway: metres to the right of the middle of the road. It goes on from one piece of road to the next with no jump */
	aside?: number;
	/** Where it goes from its lane and where it came from, the nearest first (laneTraffic.ts) */
	route?: {ahead: Lane[]; behind: Lane[]};
}

export interface Lane {
	road: RoadLine;
	/** Metres */
	length: number;
	vehicles: Vehicle[];
}

export interface Placed {
	x: number;
	z: number;
	heading: number;
}

const getLength = (points: [number, number][], scale: number): number => points.reduce(
	(sum, [x, z], i) => i === 0 ? 0 : sum + Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) / scale, 0
);

/** 估：路旁這個半徑內，高低差平均超過這麼多就算山路，公尺 */
const MountainReach = 100;
const MountainRelief = 35;

/**
 * Does the road go through mountains
 * @param getHeight of the ground in map units, null where it is not known
 * @returns null if no height is known yet
 */
export function isMountainRoad(
	{points}: RoadLine, scale: number, getHeight: (x: number, z: number) => number | null
): boolean | null {
	const reliefs: number[] = [];

	for (const [x, z] of [points[0], points[points.length >> 1], points[points.length - 1]]) {
		const around = Array.from({length: 8}, (_, i) => getHeight(
			x + Math.cos(i * Math.PI / 4) * MountainReach * scale, z + Math.sin(i * Math.PI / 4) * MountainReach * scale
		)).filter(height => height !== null);

		if (around.length === 8) {
			reliefs.push((Math.max(...around) - Math.min(...around)) / scale);
		}
	}

	return reliefs.length === 0 ? null : reliefs.reduce((sum, relief) => sum + relief, 0) / reliefs.length > MountainRelief;
}

/** One that a road like this has. On a motorway neither scooters nor motorcycles (#1438) */
export function createVehicle(
	rank: RoadRank, isMountain: boolean, random: () => number, rider: number, forward: boolean = true, isHighway: boolean = false
): Vehicle {
	const {scooterShare, motoShare, motoMountainShare} = Tuning.traffic;
	const roll = isHighway ? Infinity : random();
	const scooter = roll < scooterShare;
	// out of the same number, and with the room of a scooter: everything else on the road stays as it was
	const moto = roll < scooterShare * (isMountain ? motoMountainShare : motoShare);
	const kind = scooter ? Math.floor(random() * ScooterKinds) : pickCarKind(rank, random(), isMountain, isHighway);
	const length = scooter ? ScooterLength : CarKinds[kind].length;

	return {
		type: moto ? 'moto' : scooter ? 'scooter' : 'car',
		kind,
		paint: scooter ? 0 : Math.floor(random() * CarKinds[kind].paints.length),
		rider, length, s: 0, forward,
		left: random() < LeftShare,
		// a bus across the road would stand in the houses
		askew: (random() - 0.5) * 0.7 * Math.min(1, 4.5 / length)
	};
}

let trafficShare = 1;

/** Of the vehicles of `tuning.traffic`, how many there are from now on, for all roads (`getTrafficShare`) */
export function setTrafficShare(share: number): void {
	trafficShare = share;
}

/** Metres of road for each vehicle */
export const getSpacing = (kind: 'townSpacing' | 'mountainSpacing' | 'motorwaySpacing' | 'motorwayLaneSpacing' | 'rampLaneSpacing'): number => Tuning.traffic[kind] / trafficShare;

/**
 * The same road always gets the same vehicles, as many as `tuning.traffic` of config.json says (#526)
 * @param share of the vehicles of its direction: for one of several lanes side by side (#1324). Nothing then stands out over its ends
 */
export function createLane(road: RoadLine, scale: number, isMountain: boolean = false, share: number = null): Lane {
	let seed = Math.abs(Math.floor(road.points[0][0] * 7 + road.points[0][1] * 13 + road.points.length)) % 2147483646 + 1;
	const random = (): number => (seed = seed * 16807 % 2147483647) / 2147483647;
	// the first numbers of near seeds are near too
	random();
	random();

	const roadLength = getLength(road.points, scale);
	const vehicles: Vehicle[] = [];
	const spacing = getSpacing(road.highway ? 'motorwaySpacing' : isMountain ? 'mountainSpacing' : 'townSpacing') / (share ?? 1);

	for (const forward of road.oneway ? [true] : [true, false]) {
		const phase = random() * spacing;

		let first: Vehicle = null;
		let last: Vehicle = null;

		for (let at = phase; at < roadLength; at += spacing) {
			const vehicle = createVehicle(road.rank, isMountain, random, vehicles.length * 5 + Math.floor(phase), forward, !!road.highway);
			const {length} = vehicle;

			// moved back where it would stand in the one before it
			const end = share === null ? 0 : (length + StopGap) / 2;
			const s = Math.max(Math.min(at, roadLength - end), last ? last.s + (last.length + length) / 2 + StopGap : end);
			vehicle.s = s;

			// no room left, also for the first one coming round again
			if (share === null ? first && (s >= roadLength || first.s + roadLength - s < (first.length + length) / 2 + StopGap) : s > roadLength - end + 1e-6) {
				continue;
			}

			vehicles.push(vehicle);
			first = first ?? vehicle;
			last = vehicle;
		}
	}

	return {road, length: roadLength, vehicles};
}

/** Bodies for the car of a household */
const FamilyCars = ['sedan_body', 'hatchback_body', 'suv_small', 'suv_family', 'sedan_90s_body'];

/** The car of the player. The same number is always the same car */
export function createOwnCar(number: number): Vehicle {
	const kind = CarKinds.findIndex(({body}) => body === FamilyCars[number % FamilyCars.length]);
	const {length, paints} = CarKinds[kind];

	return {type: 'car', kind, paint: number * 7 % paints.length, rider: number, length, s: 0, forward: true, left: true, askew: 0};
}

/** A motorcycle that stands there. The same number always has the same paint */
export function createMoto(number: number = 0): Vehicle {
	return {
		type: 'moto', kind: number % ScooterKinds, paint: 0, rider: number, length: MotoLength, s: 0, forward: true, left: true, askew: 0
	};
}

/** A scooter that stands there */
export function createScooter(number: number = 0): Vehicle {
	return {
		type: 'scooter', kind: number % ScooterKinds, paint: 0, rider: 0, length: ScooterLength, s: 0, forward: true, left: true, askew: 0
	};
}

/** Where a vehicle is. Traffic keeps to the right; the ones left behind stand at the kerb, on a motorway in their lane (#1438) */
export function place({road, length}: Lane, {s, forward, askew, type, kind, aside: own}: Vehicle, scale: number, parked: boolean): Placed {
	const {points, half, isBridge, kerb, highway} = road;
	const width = type === 'car' ? CarKinds[kind].width : ScooterWidth;
	// between the railings of a bridge, also where it is hardly as wide as the car
	const room = isBridge ? Math.max(0, (kerb ?? half) - (width / 2 + 0.2) * scale) : Infinity;
	let rest = forward ? s : length - s;

	for (let i = 1; i < points.length; i++) {
		const [ax, az] = points[i - 1];
		const [bx, bz] = points[i];
		const size = Math.hypot(bx - ax, bz - az) / scale;

		if (rest > size && i < points.length - 1) {
			rest -= size;
			continue;
		}

		const t = size > 0 ? Math.min(1, rest / size) : 0;
		const sign = forward ? 1 : -1;
		const heading = Math.atan2((bx - ax) * sign, (bz - az) * sign);
		const usual = own !== undefined ? own * scale : kerb === undefined ? half / 2 : 0;
		const aside = Math.min(room, parked && !highway ? Math.max(usual, (kerb ?? half) - (type === 'car' ? width / 2 + 0.1 : 1) * scale) : usual);

		// with x east and z south, the right of somebody heading h is (-cos h, sin h)
		return {
			x: ax + (bx - ax) * t - Math.cos(heading) * aside,
			z: az + (bz - az) * t + Math.sin(heading) * aside,
			heading: heading + (parked ? askew : 0)
		};
	}

	return {x: points[0][0], z: points[0][1], heading: 0};
}

/** Like `place`, for something long: both axles are on the road, so it turns through a bend instead of jumping round */
export function placeCar(lane: Lane, car: Vehicle, scale: number, parked: boolean): Placed {
	if (parked) {
		return place(lane, car, scale, true);
	}

	const [front, rear] = getAxleReach(CarKinds[car.kind]);
	const at = (s: number): Placed => {
		let [on, rest] = [lane, s];

		// its axles may be on the way through a junction, before or behind it
		for (const next of car.route?.ahead ?? []) {
			if (rest <= on.length) {
				break;
			}

			rest -= on.length;
			on = next;
		}

		for (const before of car.route?.behind ?? []) {
			if (rest >= 0) {
				break;
			}

			on = before;
			rest += on.length;
		}

		return place(on, {...car, s: Math.max(0, Math.min(on.length, rest))}, scale, false);
	};
	const a = at(car.s + front);
	const b = at(car.s + rear);
	const [dx, dz] = [a.x - b.x, a.z - b.z];
	const t = -rear / (front - rear);

	return {
		x: b.x + dx * t,
		z: b.z + dz * t,
		heading: Math.hypot(dx, dz) > scale / 2 ? Math.atan2(dx, dz) : a.heading
	};
}

export function getFootprint({type, kind, length}: Vehicle, {x, z, heading}: Placed): Footprint {
	return {x, z, heading, length, width: type === 'car' ? CarKinds[kind].width : ScooterWidth};
}

/** A vehicle that is shown, for the ones of other roads to wait for */
export interface Shown extends Footprint {
	vehicle: Vehicle;
}

/** Does the person keep this vehicle from driving on */
export function isHeldUp(
	{x, z, heading, length}: Footprint, scale: number, person: {x: number; z: number} | null, isOnFoot: boolean
): boolean {
	if (person === null) {
		return false;
	}

	const [dx, dz] = [(person.x - x) / scale, (person.z - z) / scale];
	const ahead = dx * Math.sin(heading) + dz * Math.cos(heading);
	const aside = Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading));

	return ahead > 0 && ahead < length / 2 + StopGap && aside < 1.5 ||
		// somebody walking up to its side: it waits, to be got into (#309)
		isOnFoot && Math.abs(ahead) < length / 2 + 1 && aside < HoldAside;
}

/**
 * Drives everything on a lane. A vehicle waits for whoever stands before it, and the ones behind wait for it
 * @param isSeen is this place in the picture. At the end of its road one begins again at the start, and nobody may see that (#1460):
 * until then it stands there
 */
export function drive(
	lane: Lane, seconds: number, scale: number, person: {x: number; z: number} | null, isOnFoot: boolean = false,
	others: readonly Shown[] = [], isSeen: (x: number, z: number) => boolean = (): boolean => false
): void {
	for (const vehicle of lane.vehicles) {
		// its model may have come since it was made, and says how long it is (#525)
		if (vehicle.type === 'car') {
			vehicle.length = CarKinds[vehicle.kind].length;
		}

		const at = place(lane, vehicle, scale, false);
		const own = getFootprint(vehicle, at);
		const blocked = isHeldUp(own, scale, person, isOnFoot) ||
			lane.vehicles.some(other => other !== vehicle && other.forward === vehicle.forward &&
				other.s > vehicle.s && other.s - vehicle.s < (vehicle.length + other.length) / 2 + StopGap) ||
			others.some(other => other.vehicle !== vehicle && !lane.vehicles.includes(other.vehicle) &&
				isInTheWay(own, other, scale, CrossGap));

		if (!blocked) {
			const s = vehicle.s + Speed * seconds;

			if (s < lane.length) {
				vehicle.s = s;
			} else if (!lane.vehicles.some(other => other !== vehicle && other.forward === vehicle.forward &&
				other.s - (s - lane.length) < (vehicle.length + other.length) / 2 + StopGap) &&
				![lane.road.points[0], lane.road.points[lane.road.points.length - 1]].some(([x, z]) => isSeen(x, z))) {
				// back to the start of the road only when there is room: it waits at the end
				vehicle.s = s - lane.length;
			}
		}
	}
}
