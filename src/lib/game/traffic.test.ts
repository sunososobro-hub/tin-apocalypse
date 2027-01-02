import {CarKinds, pickCarKind, RoadRank} from './cars';
import {createLane, createOwnCar, drive, getFootprint, isMountainRoad, isOnRoad, packRoads, place, placeCar, RoadLine, unpackRoads, Vehicle} from './traffic';
import {isOverlapping} from './footprint';
import {applyTuning} from './tuning';

const road: RoadLine = {points: [[0, 0], [100, 0], [100, 100]], half: 4, oneway: false, rank: RoadRank.Main};

test('roads come through the flat numbers, moved to where their tile is', () => {
	expect(unpackRoads(packRoads([road, {...road, oneway: true}]), 10, 20)).toEqual([
		{points: [[10, 20], [110, 20], [110, 120]], half: 4, oneway: false, rank: RoadRank.Main},
		{points: [[10, 20], [110, 20], [110, 120]], half: 4, oneway: true, rank: RoadRank.Main}
	]);
});

test('on the carriageway or beside it', () => {
	expect(isOnRoad([road], 50, 3)).toBe(true);
	expect(isOnRoad([road], 50, 5)).toBe(false);
});

test('traffic keeps to the right, both ways', () => {
	const lane = createLane(road, 1);
	// heading east (+x), the right is south (+z)
	expect(place(lane, {...lane.vehicles[0], s: 50, forward: true}, 1, false).z).toBeCloseTo(2);
	expect(place(lane, {...lane.vehicles[0], s: 150, forward: false}, 1, false).z).toBeCloseTo(-2);
});

test('the same road has the same vehicles, and they wait for a person before them', () => {
	expect(createLane(road, 1)).toEqual(createLane(road, 1));
	const lane = createLane(road, 1);
	lane.vehicles = [{...lane.vehicles[0], s: 10, forward: true}];
	drive(lane, 1, 1, {x: 14, z: 2});
	expect(lane.vehicles[0].s).toBe(10);
	drive(lane, 1, 1, null);
	expect(lane.vehicles[0].s).toBeGreaterThan(10);
});

test('buses and coaches stay out of alleys, private cars are the most', () => {
	const draw = (rank: RoadRank): Record<string, number> => {
		const counts: Record<string, number> = {};

		for (let i = 0; i < 1000; i++) {
			const {body} = CarKinds[pickCarKind(rank, i / 1000)];
			counts[body] = (counts[body] ?? 0) + 1;
		}

		return counts;
	};
	const [lane, street, main] = [draw(RoadRank.Lane), draw(RoadRank.Street), draw(RoadRank.Main)];

	expect(lane.bus_city).toBeUndefined();
	expect(lane.coach).toBeUndefined();
	expect(street.bus_city).toBeGreaterThan(0);
	expect(street.coach).toBeUndefined();
	expect(main.coach).toBeGreaterThan(0);
	expect(Object.keys(main)).toHaveLength(CarKinds.length);
	expect(main.sedan_body).toBeGreaterThan(main.truck_flatbed);
	expect(main.truck_flatbed).toBeGreaterThan(main.bus_city);
});

test('a long car turns through a bend, and keeps clear of the next one by its length', () => {
	const lane = createLane(road, 1);
	const bus = {...lane.vehicles[0], type: 'car' as const, kind: CarKinds.findIndex(({body}) => body === 'bus_city'), length: 11.92, forward: true};
	const [before, middle, after] = [90, 100, 110].map(s => placeCar(lane, {...bus, s}, 1, false).heading);

	expect(before).toBeCloseTo(Math.PI / 2);
	expect(middle).toBeGreaterThan(after + 0.2);
	expect(middle).toBeLessThan(before - 0.2);
	expect(after).toBeCloseTo(0);

	lane.vehicles = [{...bus, s: 10}, {...bus, s: 24}];
	drive(lane, 1, 1, null);
	expect(lane.vehicles[0].s).toBe(10);
});

test('most cars on a mountain road are pickups, in town a few', () => {
	const pickup = CarKinds.findIndex(({body}) => body === 'pickup_body');
	const count = (isMountain: boolean): number =>
		Array.from({length: 1000}, (_, i) => pickCarKind(RoadRank.Lane, i / 1000, isMountain)).filter(kind => kind === pickup).length;

	expect(count(true)).toBeGreaterThan(500);
	expect(count(false)).toBeGreaterThan(20);
	expect(count(false)).toBeLessThan(100);
});

test('a road is in the mountains where the land around it is steep, whatever the map scale', () => {
	const scale = 1.1;

	expect(isMountainRoad(road, scale, x => x * 0.3)).toBe(true);
	expect(isMountainRoad(road, scale, x => x * 0.05)).toBe(false);
	expect(isMountainRoad(road, scale, () => null)).toBeNull();
});

test('a mountain road has about a tenth of the traffic, and config.json changes how much (#526)', () => {
	const roads = Array.from({length: 200}, (_, i): RoadLine => ({...road, points: [[i * 37, i * 11], [i * 37, i * 11 + 500]]}));
	const all = (isMountain: boolean): Vehicle[] => roads.flatMap(r => createLane(r, 1, isMountain).vehicles);
	const town = all(false);
	const share = all(true).length / town.length;

	expect(share).toBeGreaterThan(0.08);
	expect(share).toBeLessThan(0.14);

	applyTuning({traffic: {mountainSpacing: 32, scooterShare: 0}});
	expect(all(true).length).toBe(town.length);
	expect(all(true).every(({type}) => type === 'car')).toBe(true);

	for (const wrong of [0, -5, '300', null, NaN]) {
		applyTuning({traffic: {townSpacing: wrong, mountainSpacing: wrong, scooterShare: wrong === 0 ? 2 : wrong}});
		expect(all(false)).toEqual(town);
		expect(all(true).length / town.length).toBe(share);
	}

	applyTuning();
});

test('the player has a car of a household, the same one every time', () => {
	for (let i = 0; i < 97; i++) {
		const car = createOwnCar(i);

		expect(CarKinds[car.kind].paints[car.paint]).toBeDefined();
		expect(CarKinds[car.kind].body).not.toMatch(/truck|bus|taxi/);
		expect(createOwnCar(i)).toEqual(car);
	}
});

const mixer = CarKinds.findIndex(({body}) => body === 'truck_mixer');
const truck = (s: number): Vehicle => ({...createOwnCar(0), kind: mixer, length: CarKinds[mixer].length, s});
const straight: RoadLine = {points: [[0, 0], [200, 0]], half: 4, oneway: true, rank: RoadRank.Main};

test('long vehicles are not made standing in each other, however close the config puts them', () => {
	applyTuning({traffic: {townSpacing: 3}});

	for (let i = 0; i < 20; i++) {
		const lane = createLane({...straight, points: [[i, 0], [i + 200, 0]]}, 1);

		for (const [n, a] of lane.vehicles.entries()) {
			for (const b of lane.vehicles.slice(n + 1)) {
				expect(isOverlapping(getFootprint(a, place(lane, a, 1, true)), getFootprint(b, place(lane, b, 1, true)), 1)).toBe(false);
			}
		}
	}

	applyTuning({traffic: {townSpacing: 45}});
});

test('a truck does not come round the road into one that waits at its start', () => {
	const lane = createLane(straight, 1);
	lane.vehicles = [truck(199), truck(2)];
	// somebody before the one at the start holds it there
	drive(lane, 1, 1, {x: 8, z: 2});
	expect(lane.vehicles.map(({s}) => s)).toEqual([199, 2]);
	drive(lane, 2, 1, null);
	drive(lane, 1, 1, null);
	expect(Math.abs(lane.vehicles[0].s - lane.vehicles[1].s)).toBeGreaterThan(CarKinds[mixer].length);
});

test('at the end of a road nobody begins again at its start before one\'s eyes (#1460)', () => {
	const lane = createLane({...road, oneway: true}, 1);
	const run = (isSeen: (x: number, z: number) => boolean): number => {
		lane.vehicles = [{...lane.vehicles[0], s: 190}];
		drive(lane, 3, 1, null, false, [], isSeen);

		return lane.vehicles[0].s;
	};

	expect(run(() => false)).toBeCloseTo(14);
	expect(run(x => x === 0)).toBe(190);
	expect(run((_, z) => z === 100)).toBe(190);
});

test('a truck waits behind one of another road, not beside or before it', () => {
	const lane = createLane(straight, 1);
	lane.vehicles = [truck(50)];
	const other = truck(0);
	const at = (x: number, z: number, heading: number): void => drive(
		lane, 1, 1, null, false, [{vehicle: other, ...getFootprint(other, {x, z, heading})}]
	);

	at(58.5, 2.5, Math.PI / 2);
	expect(lane.vehicles[0].s).toBe(50);
	// oncoming, then behind: it drives on
	at(58.5, 2.5, -Math.PI / 2);
	at(40, 2.5, Math.PI / 2);
	expect(lane.vehicles[0].s).toBe(66);
});

test('some of the scooters are motorcycles, more of them in the mountains, and nothing else on the road changes (#1335)', () => {
	applyTuning({});
	const long: RoadLine = {...road, points: [[0, 0], [40000, 0]]};
	const count = (isMountain: boolean): number => {
		const {vehicles} = createLane(long, 1, isMountain);
		const two = vehicles.filter(({type}) => type !== 'car');

		return two.filter(({type}) => type === 'moto').length / two.length;
	};

	expect(count(false)).toBeGreaterThan(0.01);
	expect(count(false)).toBeLessThan(0.1);
	expect(count(true)).toBeGreaterThan(0.15);

	const withThem = createLane(long, 1).vehicles;
	applyTuning({traffic: {motoShare: 0}});
	const without = createLane(long, 1).vehicles;
	applyTuning({});

	expect(without.some(({type}) => type === 'moto')).toBe(false);
	expect(withThem.map(one => one.type === 'moto' ? {...one, type: 'scooter'} : one)).toEqual(without);
});
