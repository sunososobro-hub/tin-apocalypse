import getMapmoor from "~/lib/mapmoor";
import type {VectorFeatureCollection} from "../../../mapmoor/vector";
import {hasLanes, MappedRoad, packCarLanes, unpackCarLanes} from "./carLanes";
import {RoadRank} from "./cars";
import LaneTraffic, {LaneTile, Level, Surroundings, Track} from "./laneTraffic";
import {place, Vehicle} from "./traffic";

const Size = 611.4962158203125;
const nobody = (): Level => ({person: null, others: []});

/** A tile with these roads, which reach over its border as they do on the map. A meter is one map unit */
function createTile(
	roads: {points: [number, number][]; lanes?: number; roadClass?: string; oneway?: boolean; isBridge?: boolean}[], z: number = 0, signals: [number, number][] = []
): LaneTile {
	const all = roads.map(({lanes = 1, roadClass = 'residential', oneway = false, ...road}) => ({...road, lanes, roadClass, oneway, width: lanes * (oneway ? 3 : 6)}));
	const map = {
		nodes: signals.map(([px, pz]) => ({x: px, y: pz, descriptor: {type: 'trafficSignals'}})),
		polylines: all.map(({points, lanes, roadClass, oneway, width}) => ({
			nodes: points.map(([px, pz]) => ({x: px, y: pz})),
			descriptor: {
				type: 'path', pathType: 'roadway', pathMaterial: 'asphalt', roadClass, width, lanesForward: lanes, lanesBackward: oneway ? 0 : lanes
			}
		}))
	} as unknown as VectorFeatureCollection;
	const mapped = all.map(({points, roadClass, oneway, isBridge, width}): MappedRoad => ({points, roadClass, oneway, isBridge, half: width / 2}));
	const {createLaneGraph, packLaneGraph} = getMapmoor();

	return {lanes: packCarLanes(createLaneGraph({map, scale: 1}), mapped, 1, packLaneGraph), x: 0, z};
}

function seeded(): () => number {
	let seed = 11;

	return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

const street = (x: number): [number, number][] => [[x, -20], [x, 300], [x, Size + 20]];
const cross = (z: number): [number, number][] => [[-20, z], [300, z], [Size + 20, z]];

test('which roads have lanes, and what comes through the flat numbers', () => {
	expect(hasLanes('motorway', 'asphalt') || hasLanes('motorway_link', 'asphalt') || hasLanes('residential', 'gravel')).toBe(false);
	expect(hasLanes('trunk', 'asphalt') && hasLanes('residential', 'concrete')).toBe(true);

	const {lanes, graph} = unpackCarLanes(createTile([{points: [[300, -20], [300, 200], [300, 260]], roadClass: 'primary', lanes: 2}, {
		points: [[300, 260], [300, 400]], roadClass: 'primary', lanes: 2, isBridge: true
	}, {points: [[300, 400], [300, 700]], roadClass: 'primary', lanes: 2}]).lanes, getMapmoor().unpackLaneGraph);

	expect(lanes).toHaveLength(4);

	for (const [i, {rank, kerb, decks}] of lanes.entries()) {
		expect(rank).toBe(RoadRank.Main);
		expect(kerb).toBeCloseTo(graph.lanes[i].index === 0 ? 4.5 : 1.5);
		expect(decks).toHaveLength(1);
		expect(decks[0][1] - decks[0][0]).toBeGreaterThan(134);
		expect(decks[0][1] - decks[0][0]).toBeLessThan(146);
	}
});

test('a car goes on over the border of a tile, without a jump and on its side of the road', () => {
	const tiles = [createTile([{points: street(300)}]), createTile([{points: street(300)}], Size)];
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const look = (list: LaneTile[]): void => traffic.look(list, 300, Size, 180, 1, false, () => false);

	look(tiles);
	// one tile at a time
	look(tiles);

	const east = (track: Track): boolean => track.road.points[1][1] > track.road.points[0][1];
	const [vehicle] = traffic.near.filter(track => east(track) && track.road.points[0][1] < Size).flatMap(({vehicles}) => vehicles).slice(-1);
	const find = (): {x: number; z: number} => {
		const track = traffic.near.find(({vehicles}) => vehicles.includes(vehicle));

		return track && place(track, vehicle, 1, false);
	};
	let at = find();

	expect(at.z).toBeLessThan(Size);

	for (let i = 0; i < 1000 && find(); i++) {
		const next = find();

		expect(next.z - at.z).toBeLessThan(0.45);
		expect(next.z - at.z).toBeGreaterThanOrEqual(0);
		// driving east the right is south: less x
		expect(next.x).toBeCloseTo(298.5);
		at = next;
		traffic.drive(0.05, 1, true, nobody);
	}

	expect(at.z).toBeGreaterThan(Size + 180);
});

test('where the next tile has not come yet they wait at its border, and drive on when it is there', () => {
	const tiles = [createTile([{points: street(300)}]), createTile([{points: street(300)}], Size)];
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const drive = (list: LaneTile[], seconds: number): void => {
		for (let i = 0; i < seconds * 20; i++) {
			if (i % 20 === 0) {
				traffic.look(list, 300, Size, 180, 1, false, () => false);
			}

			traffic.drive(0.05, 1, true, nobody);
		}
	};
	const isBeyond = ({road: {points}}: Track): boolean => points[0][1] > Size - 1 && points[1][1] > points[0][1];

	drive(tiles.slice(0, 1), 60);

	const waiting = traffic.near.find(({next, road: {points}}) => next.length === 0 && points[points.length - 1][1] > Size - 5).vehicles.slice();

	expect(waiting.length).toBeGreaterThan(1);
	drive(tiles, 6);
	expect(traffic.near.find(isBeyond).vehicles.some(vehicle => waiting.includes(vehicle))).toBe(true);
});

// Only what the camera sees is fetched (#1460): a border with nothing behind it filled up with cars that waited for good
test('nobody waits at a border where no tile is on its way: they leave there, others come from there, and it stays as full', () => {
	const tile = createTile([{points: street(300)}]);
	const run = (around?: Surroundings): {near: Track[]; seen: Set<Vehicle>; first: number} => {
		const traffic = new LaneTraffic(getMapmoor(), seeded());
		const seen = new Set<Vehicle>();
		let first = 0;

		// the border is a hundred meters away, within reach
		for (let i = 0; i < 20 * 120; i++) {
			if (i % 20 === 0) {
				traffic.look([tile], 300, Size - 100, 180, 1, false, () => false, around);
				first = first || count(traffic);
			}

			traffic.drive(0.05, 1, true, nobody);
			traffic.near.forEach(({vehicles}) => vehicles.forEach(vehicle => seen.add(vehicle)));
		}

		return {near: traffic.near, seen, first};
	};
	const count = ({near}: LaneTraffic): number => near.reduce((sum, {vehicles}) => sum + vehicles.length, 0);
	const atEnd = (near: Track[]): Vehicle[] => near.flatMap(({vehicles, length, road: {points}}) => (
		points[points.length - 1][1] > Size - 5 && points[0][1] < Size - 5 ? vehicles.filter(({s}) => s > length - 30) : []
	));
	const open = run({getBeyond: () => 'unseen', isSeen: () => false});
	const waiting = run();

	// with a tile on its way they stand in a row there, as before
	expect(atEnd(waiting.near).length).toBeGreaterThan(2);
	expect(atEnd(open.near).length).toBeLessThan(3);
	expect(open.seen.size).toBeGreaterThan(waiting.seen.size * 1.5);

	const now = open.near.reduce((sum, {vehicles}) => sum + vehicles.length, 0);

	expect(now / open.first).toBeGreaterThan(0.6);
	expect(now / open.first).toBeLessThan(1.5);

	// where one looks at the border nobody comes out of it
	const watched = run({getBeyond: () => 'unseen', isSeen: () => true});
	const south = watched.near.filter(({road: {points}}) => points[0][1] > Size - 5);

	expect(south.length).toBe(1);
	expect(south[0].vehicles.every(({s}) => s > 100)).toBe(true);

	// and a tile with no lanes in it is the end of the road: nobody begins on the way there
	const nothing = run({getBeyond: () => 'nothing', isSeen: () => true});

	expect(atEnd(nothing.near)).toEqual([]);
});

/** A crossroads with lights in the middle of one tile */
const crossing = (): LaneTile => createTile([
	{points: street(300), lanes: 2, roadClass: 'secondary'}, {points: cross(300), lanes: 2, roadClass: 'secondary'}
], 0, [[300, 300]]);

test('at the lights they wait behind the line, and the two roads take turns', () => {
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const tile = crossing();
	const entered: Record<'street' | 'cross', number[]> = {street: [], cross: []};
	const inside = new Set<Vehicle>();
	let most = 0;

	for (let i = 0; i < 20 * 130; i++) {
		if (i % 20 === 0) {
			traffic.look([tile], 300, 300, 180, 1, false, () => false);
		}

		traffic.drive(0.05, 1, true, nobody);

		for (const track of traffic.near) {
			for (const vehicle of track.vehicles) {
				if (track.way && !inside.has(vehicle)) {
					const [[ax, az], [bx, bz]] = track.road.points;

					inside.add(vehicle);
					entered[Math.abs(bz - az) > Math.abs(bx - ax) ? 'street' : 'cross'].push(i * 0.05);
				} else if (!track.way) {
					inside.delete(vehicle);

					// whoever stands first in a lane stands with its front behind the line
					if (track.next[0]?.way && !track.vehicles.some(({s}) => s > vehicle.s) && track.length - vehicle.s < vehicle.length / 2 + 0.3) {
						most = Math.max(most, vehicle.s + vehicle.length / 2 - track.length);
					}
				}
			}
		}
	}

	expect(most).toBeGreaterThan(-0.3);

	// seconds of each round of 42 in which somebody drove in: each road has its own half
	const half = (times: number[]): Set<number> => new Set(times.map(time => Math.floor(time % 42)));
	const [a, b] = [half(entered.street), half(entered.cross)];

	expect(a.size).toBeGreaterThan(3);
	expect(b.size).toBeGreaterThan(3);
	expect(Array.from(a).filter(second => b.has(second)).length).toBeLessThanOrEqual(2);
});

// A junction of two avenues is some sixty meters wide (#1460): one turning left across it held up everybody else for a whole green
test('on a wide junction everybody gets his turn', () => {
	const wide = (points: [number, number][]): object => ({points, lanes: 4, roadClass: 'primary'});
	const tile = createTile([wide(street(300)), wide(cross(300))] as Parameters<typeof createTile>[0], 0, [[300, 300]]);
	const traffic = new LaneTraffic(getMapmoor(), seeded());
	const stood = new Map<Vehicle, number>();
	const through = new Set<Vehicle>();
	let longest = 0;

	for (let i = 0; i < 10 * 240; i++) {
		if (i % 10 === 0) {
			traffic.look([tile], 300, 300, 180, 1, false, () => false, {getBeyond: () => 'unseen', isSeen: () => false});
		}

		const was = new Map(traffic.near.flatMap(({vehicles}) => vehicles.map(vehicle => [vehicle, vehicle.s] as const)));

		traffic.drive(0.1, 1, true, nobody);

		for (const {way, vehicles} of traffic.near) {
			for (const vehicle of vehicles) {
				stood.set(vehicle, was.get(vehicle) === vehicle.s ? (stood.get(vehicle) ?? 0) + 0.1 : 0);
				longest = Math.max(longest, stood.get(vehicle));

				if (way) {
					through.add(vehicle);
				}
			}
		}
	}

	// a little more than one round of the lights. It was 63 seconds
	expect(longest).toBeLessThan(50);
	expect(through.size).toBeGreaterThan(170);
});

test('they wait for a person before them and for a car somebody has left in the lane', () => {
	const tile = createTile([{points: street(300), oneway: true}]);
	const run = (level: Level): number => {
		const traffic = new LaneTraffic(getMapmoor(), seeded());

		for (let i = 0; i < 20 * 40; i++) {
			if (i % 20 === 0) {
				traffic.look([tile], 300, 300, 180, 1, false, () => false);
			}

			traffic.drive(0.05, 1, false, () => level);
		}

		// how near to z = 300 those before it have come
		return Math.max(...traffic.near.flatMap(({vehicles}) => vehicles).map(({s, length}) => s + length / 2).filter(front => front < 301));
	};
	const left = {type: 'car', kind: 0, length: 4.6} as Vehicle;

	expect(run({person: {x: 300, z: 300}, others: []})).toBeLessThan(298.5);
	expect(run({person: {x: 300, z: 300}, others: []})).toBeGreaterThan(290);
	expect(run({person: null, others: [{vehicle: left, x: 300, z: 302, heading: 0, length: 4.6, width: 1.8}]})).toBeLessThan(299.7);
});

test('after the outbreak they stand at the kerb, the same for everybody, and who was taken stays away', () => {
	const tile = crossing();
	const look = (traffic: LaneTraffic, tiles: LaneTile[]): void => traffic.look(tiles, 300, 300, 180, 1, true, () => false);
	const [a, b] = [new LaneTraffic(getMapmoor(), seeded()), new LaneTraffic(getMapmoor())];

	look(a, [tile]);
	look(b, [tile]);

	const describe = ({near}: LaneTraffic): unknown => near.map(({vehicles}) => vehicles.map(({kind, s, left}) => [kind, s, left]));

	expect(describe(a)).toEqual(describe(b));

	const lane = a.near.find(({vehicles, road: {kerb}}) => vehicles.some(({type}) => type === 'car') && kerb > 4);
	const car = lane.vehicles.find(({type}) => type === 'car');
	const [[ax], [bx]] = lane.road.points;
	const at = place(lane, car, 1, true);

	// of the inner lane too: 6 m from the middle of the road, less half a car
	expect(Math.abs((ax === bx ? at.x : at.z) - 300)).toBeGreaterThan(4.3);

	lane.vehicles = lane.vehicles.filter(other => other !== car);

	const count = a.near.flatMap(({vehicles}) => vehicles).length;

	// the tile goes and comes back
	look(a, []);
	expect(a.near).toEqual([]);
	look(a, [{...tile, lanes: tile.lanes.slice()}]);
	expect(a.near.flatMap(({vehicles}) => vehicles)).toHaveLength(count);
});
