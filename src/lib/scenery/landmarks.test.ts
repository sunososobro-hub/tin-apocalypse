import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import {getFootbridgeRules, getRoadBridgeRules} from "~/app/world/bridgeRules";
import {getGameParams} from "~/app/world/worker/gameHooks";
import moveOntoDecks from "~/lib/tile-processing/tile3d/moveOntoDecks";
import getMapmoor from "~/lib/mapmoor";
import {finish} from "~/lib/steps";
import {MaterialNumbers} from "~/lib/tile-processing/tile3d/materialNumbers";
import trimOwnWays, {getKeptId} from "~/lib/tile-processing/tile3d/trimOwnWays";
import {createLand, getApartWays, getBends, getOwnDecks, getOwnWays, getPlace, isBelowLineLandmark, isOnLineLandmark, isPastDecks, LandmarkMaterials, LineLandmarks, moveOntoDeck, readShapes} from "./landmarks";

jest.mock('~/resources/config.json', () => ({__esModule: true, default: jest.requireActual('../../resources/config.json')}));

const Folder = path.join(__dirname, '../../resources/landmarks');
const readJSON = (file: string): any => JSON.parse(fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8'));
const index = readJSON('src/resources/landmarks/index.json');
const rules = readJSON('tools/train/landmarks.json');
const bridge = LineLandmarks.find(({decks}) => decks);
const {x: atX, z: atZ, scale} = getPlace(bridge);
const harbour = LineLandmarks.find(({name}) => name === 'danjiang_bridge');
const paint = (): null => null;
const read = (name: string): ReturnType<typeof readShapes> => {
	const data = zlib.gunzipSync(fs.readFileSync(path.join(Folder, `${name}.bin.gz`)));

	return readShapes(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
};
/** Steps of half a meter along the middle of a deck, from its end to its beginning */
const walk = (deck: number[]): [number, number][] => getBends(deck).reverse().flatMap(([x, z], i, bends) => {
	const [fromX, fromZ] = bends[i - 1] ?? [x, z];
	const count = Math.max(1, Math.ceil(Math.hypot(x - fromX, z - fromZ) * 2));

	return Array.from({length: count}, (_, k): [number, number] => [
		atX + (fromX + (x - fromX) * (k + 1) / count) * scale, atZ + (fromZ + (z - fromZ) * (k + 1) / count) * scale
	]);
});

test('the shapes are those of the pinned commit, all of them, and no picture of the reference comes with them', () => {
	expect(index.source.commit).toBe(readJSON('tools/train/train.json').commit);
	expect(LineLandmarks.map(({name}) => name)).toEqual(rules.landmarks.map(({name}: {name: string}) => name));
	expect(fs.readdirSync(Folder).sort()).toEqual(['index.json', ...LineLandmarks.map(({name}) => `${name}.bin.gz`)].sort());
	expect(LineLandmarks.map(({name}) => read(name).position.length / 3)).toEqual([69966, 9780, 37002, 83268, 5406, 9618, 64974, 10920, 10008]);
	expect(bridge.decks).toHaveLength(12);
	expect(bridge.anchors).toHaveLength(8);
});

test('a file reads back as shapes around the origin, in groups one after the other', () => {
	for (const {name, reach} of LineLandmarks) {
		const {position, groups} = read(name);
		const last = groups[groups.length - 1];

		expect(last.first + last.count).toBe(position.length / 3);

		for (const {far, count} of groups) {
			expect(far).toBeLessThanOrEqual(count);
			expect(count % 3).toBe(0);
		}

		let farthest = 0;

		for (let i = 0; i < position.length; i += 3) {
			farthest = Math.max(farthest, Math.hypot(position[i], position[i + 2]));
		}

		expect(farthest).toBeLessThanOrEqual(reach);
		expect(farthest).toBeGreaterThan(reach - 1.1);
	}
});

test('the bridge stands on the land below its feet, and waits for it', () => {
	expect(createLand(bridge, () => null)).toBeNull();
	expect(getOwnDecks(bridge, () => null, paint)).toEqual([]);

	const ground = (x: number): number => (5 + (x - atX) / scale / 100) * scale;
	const land = createLand(bridge, ground);

	expect(createLand(bridge, ground).key).toBe(land.key);
	expect(createLand(bridge, x => ground(x) + 0.5).key).not.toBe(land.key);

	for (const [x, z] of bridge.anchors) {
		expect(land.at(x, z)).toBeCloseTo(5 + x / 100, 1);
	}
});

test('a hill in the way takes the deck up, without a step, and the rest stays where it is', () => {
	const hillAt = [atX + 290 * scale, atZ + 395 * scale];
	const ground = (x: number, z: number): number => 20 * Math.exp(-((x - hillAt[0]) ** 2 + (z - hillAt[1]) ** 2) / (40 * scale) ** 2) * scale;
	const flat = getOwnDecks(bridge, () => 0, paint);
	const decks = getOwnDecks(bridge, ground, paint);

	for (const {ax, ay, az, bx, by, bz} of decks) {
		expect(ay).toBeGreaterThan(ground(ax, az) - 0.01);
		expect(Math.abs(by - ay) / Math.hypot(bx - ax, bz - az)).toBeLessThan(0.45);
	}

	expect(decks.some(({ay}, i) => ay - flat[i].ay > 5 * scale)).toBe(true);
	// the main bridge
	expect(Math.max(...decks.slice(0, 45).map(({ay}, i) => Math.abs(ay - flat[i].ay)))).toBeLessThan(0.5);
});

test('one walks up every ramp and over the bridge without a step', () => {
	const {buildBridgeDecksInSteps, createDeckIndex} = getMapmoor();
	const own = getOwnDecks(bridge, () => 3 * scale, paint);
	const decks = createDeckIndex({segments: finish(buildBridgeDecksInSteps({
		tiles: [], getGround: () => 3 * scale, rules: getRoadBridgeRules(''), scale, own
	})), scale});

	for (const deck of bridge.decks) {
		const [, , endY] = getBends(deck)[getBends(deck).length - 1];
		let feet = (3 + endY) * scale;

		for (const [x, z] of walk(deck)) {
			const near = decks.getHeights(x, z).filter(top => Math.abs(top - feet) < 0.3 * scale);

			expect(near.length).toBeGreaterThan(0);
			feet = Math.max(...near);
		}

		expect(feet / scale).toBeGreaterThan(3 + getBends(deck)[0][2] - 0.1);
	}
});

test('the ways of the map that give way are off for both kinds of bridges, and come back with the landmarks turned off', () => {
	const ways = [...bridge.ways, ...harbour.ways];

	expect(getOwnWays('')).toEqual(ways);
	expect(new Set(ways).size).toBe(ways.length);

	for (const rules of [getRoadBridgeRules(''), getFootbridgeRules('')]) {
		expect(rules.own).toEqual(ways);
		expect(rules.apart).toEqual(harbour.apart);
	}

	expect(getApartWays('?landmarks=0')).toEqual([]);
	expect(getRoadBridgeRules('?landmarks=0').own).toEqual([]);
});

test('a road that is drawn beside the deck runs on it, where it meets another road it stays', () => {
	const [[ax, az], [bx, bz]] = getBends(bridge.decks[5]).slice(20, 22);
	const length = Math.hypot(bx - ax, bz - az);
	const [midX, midZ] = [(ax + bx) / 2, (az + bz) / 2];
	const beside = (by: number): [number, number] => [atX + (midX - (bz - az) / length * by) * scale, atZ + (midZ + (bx - ax) / length * by) * scale];
	const away = ([x, z]: [number, number]): number => Math.hypot((x - atX) / scale - midX, (z - atZ) / scale - midZ);

	expect(moveOntoDeck(...beside(0.5))).toEqual(beside(0.5));
	expect(away(moveOntoDeck(...beside(3.5)))).toBeCloseTo(1.2);
	// another road
	expect(moveOntoDeck(...beside(9))).toEqual(beside(9));

	const corner = {x: atX, y: atZ};
	const node = ([x, z]: [number, number]): any => ({x: x - atX, y: z - atZ});
	const road = (id: number, nodes: any[]): any => ({nodes, osmReference: {type: 2, id}, descriptor: {type: 'path', pathType: 'roadway'}});
	const start = node([beside(3.5)[0], beside(3.5)[1]]);
	const other = road(1, [start, node(beside(30))]);
	const [own, same] = moveOntoDecks([road(bridge.ways[0], [start, node(beside(3.4)), node(beside(3.5))]), other], {ways: bridge.ways, moveTo: moveOntoDeck}, corner, scale);

	expect(own.nodes[0]).toBe(start);
	expect(away([own.nodes[1].x + atX, own.nodes[1].y + atZ])).toBeCloseTo(1.2);
	expect(same).toBe(other);
	expect(moveOntoDecks([other], {ways: bridge.ways, moveTo: moveOntoDeck}, corner, scale)).toEqual([other]);
});

test('nothing of the map is built or grows where a ride of the park stands', () => {
	const {isTaken, isBare} = getGameParams(false, false, null, true).hooks;

	for (const landmark of LineLandmarks.filter(({decks, outline}) => !decks && !outline)) {
		const place = getPlace(landmark);

		expect(isOnLineLandmark(place.x, place.z)).toBe(true);
		expect(isTaken(place.x, place.z)).toBe(true);
		expect(isBare(place.x, place.z)).toBe(true);
		expect(isTaken(place.x + 40, place.z)).toBe(false);
	}

	// the tower of a bridge, which the map has as a house of 211 m
	const {x, z, scale: size} = getPlace(harbour);

	for (const [px, pz] of [[449.2, 395.2], [451.6, 395.7]]) {
		expect(isTaken(x + px * size, z + pz * size)).toBe(true);
	}

	expect(isTaken(x + 480 * size, z + 395 * size)).toBe(false);
	// below a bridge there are trees and houses
	expect(isOnLineLandmark(atX, atZ)).toBe(false);
	expect(getGameParams(false).hooks.ownDecks).toBeUndefined();
});

describe('the bridge over the mouth of the river', () => {
	const {x: originX, z: originZ, scale: size} = getPlace(harbour);
	const Flat = 4;
	const Foot = 260;
	const ground = (): number => Flat * size;
	const own = getOwnDecks(harbour, ground, () => ({walkLeft: 0, walkRight: 0, minU: 0, maxU: 1, material: 1}), Foot);
	const main = harbour.decks.filter(deck => getBends(deck).some(([x]) => x < 0));
	/** The end over the other bank, where the map goes on */
	const [[endX, endZ], [beforeX, beforeZ]] = ((): number[][] => {
		const bends = getBends(main[0]);

		return bends[0][0] < 0 ? bends.slice(0, 2) : bends.slice(-2).reverse();
	})();
	const length = Math.hypot(endX - beforeX, endZ - beforeZ);
	const past = (meters: number): [number, number] => [endX + (endX - beforeX) / length * meters, endZ + (endZ - beforeZ) / length * meters];

	test('eight lanes side by side, for cars, buses, motorcycles and people, from bank to bank', () => {
		expect(main.map(([, forward, backward]) => forward + backward).sort()).toEqual([0, 0, 1, 1, 1, 1, 2, 2]);

		for (const deck of main) {
			const xs = getBends(deck).map(([x]) => x);

			expect(Math.max(...xs)).toBeGreaterThan(740);
			expect(Math.min(...xs)).toBeLessThan(-430);
		}

		// those without lanes are for people, no car goes by them
		expect(own.filter(({flags}) => flags === Foot).every(({paint}) => !paint)).toBe(true);
		expect(own.filter(({flags}) => !flags).every(({paint}) => !!paint)).toBe(true);
	});

	test('one walks along every deck, over the joints to the ramps, without a step or a gap', () => {
		const decks = getMapmoor().createDeckIndex({segments: own, scale: size});

		for (const deck of harbour.decks) {
			const bends = getBends(deck);

			for (let i = 1; i < bends.length; i++) {
				const [[ax, az, ay], [bx, bz, by]] = [bends[i - 1], bends[i]];
				const length = Math.hypot(bx - ax, bz - az);
				const count = Math.ceil(length * 2);

				expect(Math.abs(by - ay) / length).toBeLessThan(0.12);

				for (let k = 0; k <= count; k++) {
					const [x, z, y] = [ax + (bx - ax) * k / count, az + (bz - az) * k / count, ay + (by - ay) * k / count];
					const heights = decks.getHeights(originX + x * size, originZ + z * size);

					expect(heights.some(top => Math.abs(top / size - Flat - y) < 0.1)).toBe(true);
				}
			}
		}

		// every end up in the air but those the map goes on from lies on another deck
		for (const deck of harbour.decks) {
			for (const [end, before] of [getBends(deck).slice(0, 2), getBends(deck).slice(-2).reverse()]) {
				const on = decks.getHeights(originX + end[0] * size, originZ + end[1] * size).filter(top => Math.abs(top / size - Flat - end[2]) < 0.45);

				if (end[2] > 1 && end[0] > 0 && !(deck[1] + deck[2] === 0 && before[2] > end[2] && end[0] > 900)) {
					expect(on.length).toBeGreaterThan(1);
				}
			}
		}
	});

	test('what the map has past its end stays, and goes on from there as high as it is', () => {
		const {buildBridgeDecksInSteps, createDeckIndex, getRoadBridges} = getMapmoor();
		const [id] = harbour.ways;
		const at = ([x, z]: [number, number]): any => ({x: x * size + 2000, y: z * size + 2000});
		const line: any = {
			nodes: [-200, -50, 60, 400].map(past).map(at), osmReference: {type: 2, id}, descriptor: {type: 'path', pathType: 'roadway', width: 8, bridgeLayer: 1}
		};
		const corner = {x: originX - 2000, y: originZ - 2000};

		expect(isPastDecks(id, originX + endX * size, originZ + endZ * size)).toBe(false);
		expect(isPastDecks(id, originX + past(5)[0] * size, originZ + past(5)[1] * size)).toBe(true);
		// the other bridge gives way as a whole
		expect(isPastDecks(bridge.ways[0], originX + past(5)[0] * size, originZ + past(5)[1] * size)).toBe(false);

		// where the ring ends on the ground, below the ramps, the road goes on
		const ring = harbour.decks.map(deck => getBends(deck)).map(bends => bends[0][2] < 1 ? bends : [...bends].reverse())
			.find(([[x, , y]]) => x < 850 && y < 0.1);

		expect(isPastDecks(id, originX + 821.5 * size, originZ + 588.7 * size)).toBe(true);
		expect(isPastDecks(id, originX + ring[3][0] * size, originZ + ring[3][1] * size)).toBe(false);

		const hook = {ways: harbour.ways, isPast: isPastDecks};
		const [given, kept, ...more] = trimOwnWays([line], hook, corner, size);

		expect(more).toEqual([]);
		expect([given, kept].map(({osmReference}) => osmReference.id)).toEqual([id, getKeptId(id)]);
		expect(given.nodes[given.nodes.length - 1]).toEqual(kept.nodes[0]);
		expect([given.nodes[0], kept.nodes[kept.nodes.length - 1]]).toEqual([line.nodes[0], line.nodes[3]]);
		// the same backwards, and in a tile that only has the far part
		expect(trimOwnWays([{...line, nodes: [...line.nodes].reverse()}], hook, corner, size).map(({osmReference}) => osmReference.id)).toEqual([getKeptId(id), id]);
		expect(trimOwnWays([{...line, nodes: line.nodes.slice(2)}], hook, corner, size).map(({osmReference}) => osmReference.id)).toEqual([getKeptId(id)]);

		const rules = getRoadBridgeRules('');
		const map: any = {bridges: [given, kept], polylines: [given, kept], areas: []};
		const {pieces} = getRoadBridges({map, size: 4000, scale: size, rules, materialNumbers: MaterialNumbers});
		const decks = createDeckIndex({segments: finish(buildBridgeDecksInSteps({tiles: [{x: corner.x, z: corner.y, pieces}], getGround: ground, rules, scale: size, own})), scale: size});
		const top = (meters: number): number => Math.max(...decks.getHeights(originX + past(meters)[0] * size, originZ + past(meters)[1] * size)) / size;

		expect(Math.abs(top(4) - top(-4))).toBeLessThan(0.5);
		expect(top(398) - Flat).toBeLessThan(0.5);
	});
});

describe('the houses beside the line (#1435)', () => {
	const houses = LineLandmarks.filter(({outline}) => outline);
	const find = (name: string): (typeof LineLandmarks)[number] => houses.find(house => house.name === name);
	/** A box of the map, its middle so many meters north and east of the landmark's */
	const box = (name: string, north: number, east: number, half: number): [number, number][] => {
		const place = getPlace(find(name));

		return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): [number, number] => [
			place.x + (north + a * half) * place.scale, place.z + (east + b * half) * place.scale
		]);
	};

	test('all five are there, solid, and no name or sign of them comes along', () => {
		expect(houses.map(({name}) => name)).toEqual(['taipei_arts_centre', 'fine_arts_museum', 'expo_dome', 'expo_market', 'expo_pavilion']);
		expect(houses.every(({solid}) => solid)).toBe(true);
		expect(rules.landmarks.find(({name}: {name: string}) => name === 'fine_arts_museum').leave).toContain('北美館_館名');
	});

	test('every shape is inside the outline, and every group has a material', () => {
		for (const house of houses) {
			const {position, groups} = read(house.name);
			const {x, z, scale: meter} = getPlace(house);
			let outside = 0;

			for (let i = 0; i < position.length; i += 9) {
				const middle = [0, 2].map(axis => (position[i + axis] + position[i + 3 + axis] + position[i + 6 + axis]) / 3);

				outside += isOnLineLandmark(x + middle[0] * meter, z + middle[1] * meter) ? 0 : 1;
			}

			expect(outside).toBe(0);
			groups.forEach(({key}) => expect(key === '' || key in LandmarkMaterials).toBe(true));
		}
	});

	test('a building of the map in its place gives way, one beside it or that only touches it stays', () => {
		expect(isBelowLineLandmark(box('taipei_arts_centre', 0, 0, 20))).toBe(true);
		expect(isBelowLineLandmark(box('taipei_arts_centre', 0, 120, 20))).toBe(false);
		expect(isBelowLineLandmark(box('expo_dome', 0, 120, 30))).toBe(false);
		expect(getGameParams(false, false, null, true).hooks.isCrossed(box('expo_pavilion', 0, 0, 10))).toBe(true);
		expect(getGameParams(false).hooks.isCrossed).toBeUndefined();
	});

	test('a house is set on the highest ground below it, not on a hill beside it', () => {
		const house = find('expo_pavilion');
		const {x, scale: meter} = getPlace(house);
		const ground = (px: number): number => (px - x) / meter > house.reach + 5 ? 30 * meter : 4 * meter;

		expect(createLand(house, ground).at(0, 0)).toBeCloseTo(4);
		expect(createLand(house, () => null)).toBeNull();
	});
});
