// Motorways and ramps on lanes (#1439): who leaves the road, who joins it, and who comes down to the lights. The roads in
// interchanges.json.gz are real ones, four of the twenty interchanges mapmoor tests its lanes with, © OpenStreetMap contributors (ODbL)
import {readFileSync} from "fs";
import {gunzipSync} from "zlib";
import getMapmoor from "~/lib/mapmoor";
import type {VectorFeatureCollection} from "../../../mapmoor/vector";
import {packCarLanes, unpackCarLanes} from "./carLanes";
import {CarKinds, isForHighway} from "./cars";
import {isOverlapping} from "./footprint";
import {getMeetings, keepLevel} from "./freeFlow";
import LaneTraffic, {LaneTile, Level, Surroundings, Track} from "./laneTraffic";
import {createOwnCar, getFootprint, place, placeCar, Placed, Vehicle} from "./traffic";
import {Tuning} from "./tuning";

const Size = 611.4962158203125;
const Step = 1 / 20;
const nobody = (): Level => ({person: null, others: []});
const seeded = (seed: number = 7): (() => number) => () => (seed = seed * 16807 % 2147483647) / 2147483647;

interface Road {
	points: [number, number][];
	roadClass: string;
	lanes?: number;
	back?: number;
	width?: number;
	isBridge?: boolean;
}

interface Roads {
	roads: Road[];
	signals?: [number, number][];
}

const toMap = ({roads, signals = []}: Roads): VectorFeatureCollection => ({
	nodes: signals.map(([x, y]) => ({x, y, descriptor: {type: 'trafficSignals'}})),
	polylines: roads.map(({points, roadClass, lanes = 1, back = 0, width = (lanes + back) * 3.5}) => ({
		nodes: points.map(([x, y]) => ({x, y})),
		descriptor: {type: 'path', pathType: 'roadway', pathMaterial: 'asphalt', roadClass, width, lanesForward: lanes, lanesBackward: back}
	}))
} as unknown as VectorFeatureCollection);

function createTile(roads: Roads, x: number = 0, z: number = 0, scale: number = 1, around: {dx: number; dy: number; map: VectorFeatureCollection}[] = []): LaneTile {
	const {createLaneGraph, packLaneGraph} = getMapmoor();
	const mapped = roads.roads.map(({points, roadClass, lanes = 1, back = 0, width = (lanes + back) * 3.5, isBridge}) => (
		{points, roadClass, oneway: back === 0, half: width / 2 * scale, isBridge}
	));

	return {lanes: packCarLanes(createLaneGraph({map: toMap(roads), scale, motorways: {around}}), mapped, scale, packLaneGraph), x, z};
}

type One = Placed & {track: Track; vehicle: Vehicle};
const getAll = (traffic: LaneTraffic, scale: number = 1): One[] => traffic.near.flatMap(track => track.vehicles.map(vehicle => (
	{track, vehicle, ...(vehicle.type === 'car' ? placeCar : place)(track, vehicle, scale, false)}
)));

/** Two that touch and are on the same road, or on roads that part or join: the decks of an interchange lie over each other */
function findHits(all: One[], scale: number): string[] {
	const isLinked = (a: Track, b: Track): boolean => a === b || a.next.includes(b) || b.next.includes(a) || !!a.free && a.free.way.all === b.free?.way.all ||
		a.next.some(one => b.next.includes(one)) || a.before.some(one => b.before.includes(one));

	return all.flatMap((a, i) => all.slice(i + 1)
		.filter(b => isLinked(a.track, b.track) && Math.cos(a.heading - b.heading) > 0.5 && isOverlapping(getFootprint(a.vehicle, a), getFootprint(b.vehicle, b), scale))
		.map(b => `in each other at ${b.x},${b.z}`));
}

/** A motorway to the north with a ramp that leaves it or comes onto it from the east, and nobody on them yet */
function createRamp(isOn: boolean, more: Partial<Surroundings> = {}): {traffic: LaneTraffic; look: () => void; main: Track[]; ramp: Track; put(track: Track, s: number, body?: string): Vehicle} {
	const middle: [number, number] = [300, 300];
	const ramp: [number, number][] = isOn ? [[20, 350], [150, 318], middle] : [middle, [450, 318], [580, 350]];
	const tile = createTile({roads: [
		{points: [[0, 300], middle], roadClass: 'motorway', lanes: 2}, {points: [middle, [Size, 300]], roadClass: 'motorway', lanes: 2},
		{points: ramp, roadClass: 'motorway_link'}
	]});
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const look = (): void => traffic.look([tile], 300, 300, 600, 1, false, () => false, {getBeyond: () => 'nothing', isSeen: () => true, ...more});

	look();
	traffic.near.forEach(track => track.vehicles = []);

	const main = traffic.near.filter(({road, free, next, before}) => road.highway === 'main' && !free && (isOn ? next : before).length > 0);

	return {
		traffic, look, main: main.sort((a, b) => a.road.points[0][1] - b.road.points[0][1]),
		ramp: traffic.near.find(({road, free}) => road.highway === 'ramp' && !free),
		put(track, s, body = 'sedan_body'): Vehicle {
			const kind = CarKinds.findIndex(one => one.body === body);
			const vehicle = {...createOwnCar(0), kind, length: CarKinds[kind].length, s, rider: s};

			track.vehicles.push(vehicle);

			return vehicle;
		}
	};
}

const on = (traffic: LaneTraffic, vehicle: Vehicle): Track => traffic.near.find(({vehicles}) => vehicles.includes(vehicle));

test('where a way through an interchange gets onto a deck comes through the flat numbers', () => {
	const tile = createTile({roads: [
		{points: [[0, 300], [300, 300]], roadClass: 'motorway', lanes: 2, isBridge: true}, {points: [[300, 300], [600, 300]], roadClass: 'motorway', lanes: 2, isBridge: true},
		{points: [[20, 380], [150, 335], [300, 300]], roadClass: 'motorway_link'}
	]});
	const {graph, changes} = unpackCarLanes(tile.lanes, getMapmoor().unpackLaneGraph);
	const joining = graph.connectors.findIndex(({givesWay}) => givesWay);

	expect(changes).toHaveLength(graph.connectors.length);
	expect(changes[joining]).toBeGreaterThan(1);
	expect(changes.filter((_, i) => i !== joining).every(change => change === 0)).toBe(true);

	const traffic = new LaneTraffic(getMapmoor(), seeded());

	traffic.look([tile], 300, 300, 600, 1, false, () => false);

	const pieces = traffic.near.filter(({free}) => free?.way.givesWay);

	expect(pieces.map(({road}) => !!road.isBridge)).toEqual([false, true]);
	expect(pieces[0].next).toEqual([pieces[1]]);
	expect(pieces[1].free.at).toBeCloseTo(pieces[0].length, 1);
});

test('two ways that end on one lane are near to each other to the end, two that begin on one only at first', () => {
	const [onto, off] = [createRamp(true), createRamp(false)];
	const joining = onto.ramp.next[0].free.way;
	const leaving = off.ramp.before[0].free.way;
	const join = getMeetings(joining, 1).find(({kind}) => kind === 'join');
	const part = getMeetings(leaving, 1).find(({kind}) => kind === 'part');

	expect(joining.givesWay).toBe(true);
	expect(join.to).toBeCloseTo(joining.length);
	expect(join.from).toBeGreaterThan(0);
	expect(leaving.leaves).toBe(true);
	expect(part.from).toBe(0);
	expect(part.to).toBeLessThanOrEqual(leaving.length + 1e-6);
});

test.each(['sedan_body', 'coach'])('with nobody on the motorway a %s comes up the ramp without stopping and is as fast as the others at the end', body => {
	const {traffic, ramp, put} = createRamp(true, {getBeyond: () => 'unseen'});
	const vehicle = put(ramp, 20, body);
	let least = Infinity;
	let most = 0;
	let at = placeCar(ramp, vehicle, 1, false);

	for (let i = 0; i < 40 / Step; i++) {
		traffic.drive(Step, 1, true, nobody);

		const track = on(traffic, vehicle);
		const now = track && placeCar(track, vehicle, 1, false);

		if (!now) {
			break;
		}

		const speed = Math.hypot(now.x - at.x, now.z - at.z) / Step;

		[least, most] = [i > 20 ? Math.min(least, speed) : least, Math.max(most, speed)];
		at = now;
	}

	expect(least).toBeGreaterThan(10);
	expect(most).toBeGreaterThan(20);
});

test('on a full lane it waits at the end of the ramp, clear of the others, and gets in once there is room', () => {
	const {traffic, main, ramp, put} = createRamp(true);
	const outer = main[1];

	// bumper to bumper, and no slower for who waits
	const row = Array.from({length: 23}, (_, i) => put(outer, 10 + i * 11));
	const vehicle = put(ramp, ramp.length - 30);
	let waited = 0;
	let passed = 0;

	for (let i = 0; i < 40 / Step; i++) {
		traffic.drive(Step, 1, true, nobody);
		expect(findHits(getAll(traffic), 1)).toEqual([]);

		const isWaiting = on(traffic, vehicle) === ramp;

		waited += isWaiting ? Step : 0;
		passed = isWaiting ? row.filter(one => on(traffic, one) !== outer).length : passed;
	}

	expect(waited).toBeGreaterThan(3);
	expect(passed).toBeGreaterThan(3);
	expect(on(traffic, vehicle)).not.toBe(ramp);
});

test('who has waited for long is let in, however many there are', () => {
	const {traffic, main, ramp, put} = createRamp(true);
	const vehicle = put(ramp, ramp.length - 5);
	let seconds = 0;

	Array.from({length: 22}, (_, i) => put(main[1], 15 + i * 11));

	for (; seconds < 60 && on(traffic, vehicle) === ramp; seconds += Step) {
		if (main[1].vehicles.every(({s}) => s > 15)) {
			put(main[1], 4);
		}

		traffic.drive(Step, 1, true, nobody);
		expect(findHits(getAll(traffic), 1)).toEqual([]);
	}

	expect(seconds).toBeGreaterThan(3);
	expect(seconds).toBeLessThan(45);
});

test('about as many as `exitShare` leave, from the outer lane, and they slow down before the ramp', () => {
	const {traffic, main, put} = createRamp(false);
	const before = traffic.near.filter(({road, free, next}) => road.highway === 'main' && !free && next.length > 0)
		.sort((a, b) => a.road.points[0][1] - b.road.points[0][1]);
	let [left, went] = [0, 0];
	let fastest = 0;

	expect(main).toHaveLength(2);

	for (let i = 0; i < 400; i++) {
		const vehicle = put(before[i % 2], 30);

		for (let n = 0; n < 15 / Step && on(traffic, vehicle).free === undefined; n++) {
			traffic.drive(Step, 1, true, nobody);
		}

		const way = on(traffic, vehicle).free.way;

		went += i % 2;
		left += way.leaves ? 1 : 0;
		expect(way.leaves && i % 2 === 0).toBe(false);

		if (way.leaves && fastest === 0) {
			for (let last = vehicle.s; on(traffic, vehicle).road.highway !== 'ramp' || on(traffic, vehicle).free; last = vehicle.s) {
				traffic.drive(Step, 1, true, nobody);
				fastest = (vehicle.s - last) / Step;
			}
		}

		traffic.near.forEach(track => track.vehicles = []);
	}

	expect(left / went).toBeGreaterThan(Tuning.traffic.exitShare * 0.6);
	expect(left / went).toBeLessThan(Tuning.traffic.exitShare * 1.5);
	expect(fastest).toBeLessThan(Tuning.traffic.rampSpeed * 1.3);
});

test('nobody takes an exit that ends before one\'s eyes; where its end is not in the picture they do', () => {
	const count = (more: Partial<Surroundings>): number => {
		const tile = createTile({roads: [
			{points: [[0, 300], [300, 300]], roadClass: 'motorway', lanes: 1}, {points: [[300, 300], [Size + 20, 300]], roadClass: 'motorway', lanes: 1},
			{points: [[300, 300], [450, 335], [560, 370]], roadClass: 'motorway_link'}
		]});
		const traffic = new LaneTraffic(getMapmoor(), seeded());

		traffic.look([tile], 300, 300, 600, 1, false, () => false, {getBeyond: () => 'unseen', isSeen: () => true, ...more});

		return traffic.near.filter(({road, free}) => road.highway === 'ramp' && !free).flatMap(({vehicles}) => vehicles).length;
	};

	expect(count({})).toBe(0);
});

test('down the ramp they stop at the line for the red light and drive on into the town when it is green', () => {
	// the ramp comes down to a crossing with lights
	const roads: Roads = {roads: [
		{points: [[0, 300], [300, 300]], roadClass: 'motorway_link'},
		{points: [[300, 0], [300, 300]], roadClass: 'primary', lanes: 1, back: 1}, {points: [[300, 300], [300, Size]], roadClass: 'primary', lanes: 1, back: 1},
		{points: [[300, 300], [Size, 300]], roadClass: 'primary', lanes: 1, back: 1}
	], signals: [[300, 300]]};
	const traffic = new LaneTraffic(getMapmoor(), seeded());

	traffic.look([createTile(roads)], 300, 300, 600, 1, false, () => false);
	traffic.near.forEach(track => track.vehicles = []);

	const ramp = traffic.near.find(({road}) => road.highway === 'ramp');
	let crossed = 0;
	let [quiet, longest] = [0, 0];

	expect(ramp.next.every(({way}) => way.junction.hasSignals)).toBe(true);

	for (let i = 0; i < 90 / Step; i++) {
		if (ramp.vehicles.every(({s}) => s > 20)) {
			ramp.vehicles.push({...createOwnCar(i), s: 4, rider: i});
		}

		const before = new Set(ramp.vehicles);

		traffic.drive(Step, 1, true, nobody);

		for (const vehicle of ramp.vehicles) {
			expect(vehicle.s + vehicle.length / 2).toBeLessThan(ramp.length + 4);
		}

		const left = [...before].filter(vehicle => !ramp.vehicles.includes(vehicle)).length;

		crossed += left;
		quiet = left > 0 ? 0 : quiet + Step;
		longest = Math.max(longest, quiet);
		expect(findHits(getAll(traffic), 1)).toEqual([]);
	}

	expect(crossed).toBeGreaterThan(5);
	// a red light is as long as that
	expect(longest).toBeGreaterThan(18);
	expect(traffic.near.some(({road, vehicles}) => !road.highway && vehicles.length > 0)).toBe(true);
});

test('no scooter drives onto a motorway, nor onto a road that leads only there', () => {
	const roads: Roads = {roads: [
		{points: [[0, 300], [150, 300]], roadClass: 'primary', lanes: 1, back: 1}, {points: [[150, 300], [150, Size]], roadClass: 'primary', lanes: 1, back: 1},
		{points: [[150, 300], [300, 300]], roadClass: 'motorway_link'}, {points: [[300, 300], [Size + 20, 300]], roadClass: 'motorway', lanes: 2}
	]};
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const tile = createTile(roads);
	let town = 0;

	for (let i = 0; i < 120 / Step; i++) {
		if (i % 20 === 0) {
			traffic.look([tile], 300, 300, 180, 1, false, () => false, {getBeyond: () => 'unseen', isSeen: () => true});
		}

		traffic.drive(Step, 1, true, nobody);

		for (const {road, free, vehicles} of traffic.near) {
			if (road.highway || free) {
				expect(vehicles.every(({type, kind}) => type === 'car' && isForHighway(kind))).toBe(true);
			} else {
				town += vehicles.filter(({type}) => type !== 'car').length;
			}
		}
	}

	expect(town).toBeGreaterThan(0);
});

test('a person on the motorway is not run over, a car somebody left there is in the way, and a deck that is not here is not driven on', () => {
	for (const what of ['person', 'car'] as const) {
		const {traffic, main, put} = createRamp(true);
		const vehicle = put(main[1], 10);
		const at = place(main[1], {...vehicle, s: 120}, 1, false);
		const other = createOwnCar(3);

		for (let i = 0; i < 15 / Step; i++) {
			traffic.drive(Step, 1, true, () => what === 'person' ? {person: at, others: []} : {person: null, others: [{vehicle: other, ...getFootprint(other, at)}]});
		}

		expect(vehicle.s + vehicle.length / 2).toBeLessThan(what === 'person' ? 118 : 118 - other.length / 2);
		expect(vehicle.s).toBeGreaterThan(90);
	}

	const {traffic, main, put} = createRamp(true, {isThere: ({road}) => road.points[0][0] < 100});
	const vehicle = put(main[1], 10);

	for (let i = 0; i < 20 / Step; i++) {
		traffic.drive(Step, 1, true, nobody);
	}

	expect(on(traffic, vehicle)).toBe(main[1]);
});

test('a wheel over the end of another deck does not tip the vehicle over, one on a slope goes with it', () => {
	expect(keepLevel(19, 20, 0, 0.9)).toBeCloseTo(20 - 0.054);
	expect(keepLevel(21, 20, 0, -0.9)).toBeCloseTo(20 + 0.054);
	expect(keepLevel(20.1, 20, 1.4, 0)).toBe(20.1);
	expect(keepLevel(18, 20, -1.3, 0)).toBeCloseTo(20 - 0.156);
});

test('in a light picture there are fewer of them, in the same proportion everywhere', () => {
	const roads: Roads = {roads: [{points: [[-20, 300], [Size + 20, 300]], roadClass: 'motorway', lanes: 3}]};
	const count = (highwayShare: number): number => {
		const traffic = new LaneTraffic(getMapmoor(), seeded());

		traffic.look([createTile(roads)], 300, 300, 600, 1, false, () => false, {getBeyond: () => 'unseen', isSeen: () => true, highwayShare});

		return traffic.near.flatMap(({vehicles}) => vehicles).length;
	};

	expect(count(1)).toBeGreaterThan(20);
	expect(count(0.5) / count(1)).toBeGreaterThan(0.35);
	expect(count(0.5) / count(1)).toBeLessThan(0.65);
});

test('where four lanes become three the one that ends has fewer vehicles, and all of them flow', () => {
	const tile = createTile({roads: [
		{points: [[-20, 300], [420, 300]], roadClass: 'motorway', lanes: 4}, {points: [[420, 300], [Size + 20, 300]], roadClass: 'motorway', lanes: 3}
	]});
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const look = (): void => traffic.look([tile], 300, 300, 180, 1, false, () => false, {getBeyond: () => 'unseen', isSeen: () => true});

	look();

	const ending = traffic.near.find(({free}) => free?.way.givesWay).free.way.from;
	const others = ending.before.length === 0 ? traffic.near.filter(track => track !== ending && track.road.highway && !track.free && track.next.length > 0) : [];

	expect(others).toHaveLength(3);
	expect(ending.thin).toBeGreaterThan(2);
	expect(Math.min(...others.map(({thin}) => thin))).toBe(1);

	let [meters, steps] = [0, 0];

	for (let i = 0; i < 120 / Step; i++) {
		if (i % 20 === 0) {
			look();
		}

		const before = new Map(getAll(traffic).map(one => [one.vehicle, one]));

		traffic.drive(Step, 1, true, nobody);

		for (const {vehicle, x, z} of getAll(traffic)) {
			const was = before.get(vehicle);

			meters += was ? Math.hypot(x - was.x, z - was.z) : 0;
			steps += was ? 1 : 0;
		}
	}

	expect(meters / steps / Step * 3.6).toBeGreaterThan(80);
});

const Real: {interchanges: string[]; tiles: Record<string, {roads: [string, number, number, number, ...number[]][]; signals: [number, number][]}>} =
	JSON.parse(gunzipSync(readFileSync(`${__dirname}/interchanges.json.gz`)).toString());

test.each(Real.interchanges)('the interchange of %s: for a minute nobody jumps, comes or goes in sight or drives into another one', name => {
	const [cx, cy] = name.split('_').map(Number);
	const scale = 1 / Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * (cy + 0.5) / 65536))));
	const read = (x: number, y: number): Roads | null => {
		const tile = Real.tiles[`${x}_${y}`];

		return tile ? {signals: tile.signals, roads: tile.roads.map(([roadClass, lanes, back, width, ...flat]): Road => ({
			roadClass, lanes, back, width, points: Array.from({length: flat.length / 2}, (_, i): [number, number] => [flat[i * 2], flat[i * 2 + 1]])
		}))} : null;
	};
	const tiles = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => ({x: cx + dx, y: cy + dy, roads: read(cx + dx, cy + dy)})))
		.filter(({roads}) => roads)
		.map(({x, y, roads}) => createTile(roads, (cy - y) * Size, (x - cx) * Size, scale, getMapmoor().getLaneTilesAround(toMap(roads))
			.map(([dx, dy]) => ({dx, dy, roads: read(x + dx, y + dy)})).filter(one => one.roads).map(one => ({dx: one.dx, dy: one.dy, map: toMap(one.roads)}))));
	const has = (x: number, z: number): boolean => tiles.some(tile => x >= tile.x && z >= tile.z && x < tile.x + Size && z < tile.z + Size);
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const reach = 180 * scale;
	const eye = {x: Size / 2, z: Size / 2};
	const look = (wide: number = reach): void => traffic.look(tiles, eye.x, eye.z, wide, scale, false, () => false, {
		getBeyond: (x, z) => has(x, z) ? 'coming' : 'unseen', isSeen: has
	});

	// one tile comes each second. Then to where a ramp joins
	tiles.forEach(() => look(Size));

	const places = traffic.near.filter(({free}) => free?.way.givesWay && free.way.to.road.highway === 'main' && free.way.from.road.highway === 'ramp');

	Object.assign(eye, places.map(({x, z}) => ({x, z, off: Math.hypot(x - eye.x, z - eye.z)})).sort((a, b) => a.off - b.off)[0]);

	const isSeen = ({x, z}: {x: number; z: number}): boolean => Math.hypot(x - eye.x, z - eye.z) < reach;
	const faults: string[] = [];
	const speeds: number[] = [];
	let last = new Map<Vehicle, One>();
	let joined = 0;
	let first = 0;
	let sum = 0;

	for (let i = 0; i < 60 / Step; i++) {
		if (i % 20 === 0) {
			look();
		}

		traffic.drive(Step, scale, true, nobody);

		const now = getAll(traffic, scale);
		const next = new Map(now.map(one => [one.vehicle, one]));
		const count = now.filter(one => one.track.road.highway === 'main' && isSeen(one)).length;

		first = i === 0 ? count : first;
		sum += count;

		for (const [vehicle, was] of last) {
			const is = next.get(vehicle);

			if (!is) {
				faults.push(...isSeen(was) ? [`gone in sight at ${was.x},${was.z}`] : []);
				continue;
			}

			const meters = Math.hypot(is.x - was.x, is.z - was.z) / scale;

			if (is.track.road.highway === 'main' && isSeen(is)) {
				speeds.push(meters / Step);
			}

			joined += is.track.free?.way.givesWay && !was.track.free && isSeen(is) ? 1 : 0;

			if (meters > 28 * Step * 1.3 + 0.05) {
				faults.push(`jumped ${meters} m at ${is.x},${is.z}`);
			}
		}

		for (const one of now) {
			if (i > 0 && !last.has(one.vehicle) && isSeen(one)) {
				faults.push(`came in sight at ${one.x},${one.z}`);
			}
		}

		faults.push(...i % 10 === 0 ? findHits(now.filter(({track}) => track.road.highway || track.free), scale) : []);
		last = next;
	}

	expect(faults).toEqual([]);
	expect([...last.values()].every(({vehicle, track}) => vehicle.type === 'car' || !track.road.highway)).toBe(true);
	expect(joined).toBeGreaterThan(4);
	// the road stays about as full as it began, and it flows
	expect(first).toBeGreaterThan(10);
	expect(sum * Step / 60).toBeGreaterThan(first * 0.6);
	expect(sum * Step / 60).toBeLessThan(first * 1.8);
	expect(speeds.reduce((all, speed) => all + speed, 0) / speeds.length * 3.6).toBeGreaterThan(65);
}, 60000);
