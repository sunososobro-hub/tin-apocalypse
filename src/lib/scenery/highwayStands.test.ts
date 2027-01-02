import type {Barrier, EdgePoint, MotorwayEdges, Shoulder} from "../../../mapmoor/motorways";
import getMapmoor from "~/lib/mapmoor";
import type {HighwayData} from "~/lib/scenery/highwaySigns";
import placeHighways, {HighwayPlacing, HighwayStand, layBarrier} from "./highwayStands";

// A freeway of two ways that runs north: 12 m wide each, one barrier between them. Map units are meters here
const line = (z: number, from: number = 0, to: number = 400, y: number = 10): EdgePoint[] =>
	Array.from({length: (to - from) / 4 + 1}, (_, i): EdgePoint => [from + i * 4, y, z]);
const south = (points: EdgePoint[]): EdgePoint[] => [...points].reverse();
const barrier = (points: EdgePoint[], more: Partial<Barrier> = {}): Barrier => ({kind: 'outer', isMedian: false, isShared: false, traffic: -1, points, ...more});
const shoulder = (points: EdgePoint[], side: 1 | -1): Shoulder => ({kind: side === 1 ? 'outer' : 'inner', isBridge: false, side, road: points, line: points, edge: points});
const edges: MotorwayEdges = {
	barriers: [barrier(line(14.3)), barrier(south(line(-14.3))), barrier(line(0), {kind: 'median', isMedian: true, isShared: true, traffic: 1})],
	shoulders: [shoulder(line(14), 1), shoulder(line(1), -1), shoulder(south(line(-14)), 1), shoulder(south(line(-1)), -1)],
	decks: []
};
const data: HighwayData = {
	source: '', made: '', roads: [['1', '北']], exits: [['圓山', 'Yuanshan', '23'], ['台北', 'Taipei', '25']], junctions: [], signs: []
};

function run(more: Partial<HighwayPlacing> = {}): HighwayStand[] {
	const steps = placeHighways({
		edges, decks: getMapmoor().createDeckIndex(), scale: 1, rules: {lampEvery: 32, lampReach: 600}, data, signs: [], junctions: [], ...more
	});

	for (;;) {
		const {done, value} = steps.next();

		if (done) {
			return value as HighwayStand[];
		}
	}
}

const count = (stands: HighwayStand[], model: string): number => stands.filter(stand => stand.model === model).length;
/** Where the front (+z) of a model looks */
const frontOf = ({along: [x, , z]}: HighwayStand): number[] => [-z, x];

it('lays sections that touch and turn their steel to the road', () => {
	const stands = layBarrier(edges.barriers[0], 1, [true, true]);
	const sections = stands.filter(({model}) => model === 'steelGuardrail');

	expect(sections).toHaveLength(100);
	sections.forEach((stand, i) => {
		expect(stand.x).toBeCloseTo(2 + i * 4);
		// the road is west of it
		expect(frontOf(stand)[1]).toBeCloseTo(-1);
	});
	expect(count(stands, 'steelGuardrailEnd') + count(stands, 'steelGuardrailStart')).toBe(2);
	// each end goes on away from the barrier
	const [start, end] = stands.slice(-2);

	expect([start.x, end.x]).toEqual([0, 400]);
	expect([start, end].map(({model, along}) => along[0] * (model === 'steelGuardrailStart' ? -1 : 1))).toEqual([-1, 1]);
});

it('climbs with the road', () => {
	const points = line(0).map(([x, , z]): EdgePoint => [x, x / 20, z]);
	const [first] = layBarrier(barrier(points, {kind: 'bridge'}), 1, [false, false]);

	expect(first.model).toBe('concreteBarrier');
	expect(first.along[1] / first.along[0]).toBeCloseTo(0.05);
});

it('does not follow every bump on the land, and stays on it', () => {
	const bumpy = line(0).map(([x, y, z], i): EdgePoint => [x, y + (i % 7 === 3 ? 0.5 : 0), z]);
	const sections = layBarrier(barrier(bumpy), 1, [false, false]).map(({y}) => y);
	const steps = sections.slice(1).map((y, i) => Math.abs(y - sections[i]));

	expect(Math.max(...steps)).toBeLessThan(0.15);
	expect(Math.min(...sections)).toBeGreaterThanOrEqual(10);
});

it('has an end only where the barrier ends', () => {
	const cut = {...edges, barriers: [barrier(line(14.3, 0, 200)), barrier(line(14.3, 200, 400))]};

	expect(run({edges: cut}).filter(({model}) => /End|Start/.test(model))).toHaveLength(2);
	expect(run({edges: cut, isLoaded: x => x < 400}).filter(({model}) => /End|Start/.test(model))).toHaveLength(1);
});

it('spans the road with a gantry whose bays fit, and turns the plates to the drivers', () => {
	const stands = run({signs: [{x: 200, z: 7.5, sign: [0, 0, 0, 0, 0, 0, 1000, 1, 3]}]});
	const legs = stands.filter(({model}) => model === 'gantryLeg').map(({z}) => z);
	const bays = stands.filter(({model}) => model === 'gantryBay');
	const plates = stands.filter(({model}) => model === 'signGreenLarge');

	expect(legs).toHaveLength(2);
	expect(Math.min(...legs)).toBeCloseTo(0.7);
	expect(Math.max(...legs)).toBeCloseTo(15.25);
	expect(bays).toHaveLength(7);
	expect(Math.abs(Math.hypot(...bays[0].along) - 1)).toBeLessThan(0.15);
	expect(plates.map(({face}) => face.words[0].text)).toEqual(['國道1號 北向', '圓山']);
	plates.forEach(plate => expect(frontOf(plate)[0]).toBeCloseTo(-1));
	// the exit is on the right, and neither hangs over the edge
	expect(plates[0].z).toBeLessThan(plates[1].z);
	expect(plates[1].z + 2.4).toBeLessThan(15.25);
	expect(plates[1].z - plates[0].z).toBeGreaterThan(4.8);
});

it('puts nothing between the road and a ramp beside it, but beyond both', () => {
	// the ramp joins: no barrier at z 14.3 any more, but one beyond the ramp
	const joined: MotorwayEdges = {
		...edges, barriers: [barrier(line(20.3)), ...edges.barriers.slice(1)], shoulders: [...edges.shoulders, shoulder(line(20), 1), shoulder(line(15), -1)]
	};
	const stands = run({edges: joined, signs: [{x: 200, z: 7.5, sign: [0, 0, 0, 0, 0, 0, 1000, 1, 3]}]});

	expect(stands.filter(({model}) => model === 'gantryLeg').map(({z}) => z).sort((a, b) => a - b)[1]).toBeCloseTo(21.25);
});

it('has an arm with one plate further out, the smaller plate first', () => {
	const armOf = (meters: number): HighwayStand[] => run({signs: [{x: 200, z: 7.5, sign: [0, 0, 0, 0, 0, 0, meters]}]}).filter(({model}) => /^sign/.test(model));

	expect(armOf(2000).map(({model}) => model)).toEqual(['signCantilever', 'signGreenMedium']);
	expect(armOf(500).map(({model}) => model)).toEqual(['signCantilever', 'signGreenLarge']);

	const [post, plate] = armOf(500);

	expect(post.z).toBeCloseTo(15.25);
	expect(plate.z).toBeCloseTo(11.25);
});

it('puts small plates behind the right barrier', () => {
	const [plate] = run({signs: [{x: 200, z: 7.5, sign: [0, 0, 0, 2, 0, 23]}]}).filter(({model}) => model === 'kilometrePlate');

	expect(plate.z).toBeCloseTo(14.9);
	expect(frontOf(plate)[0]).toBeCloseTo(-1);
});

it('puts the sign of an exit where the barriers begin again', () => {
	const ramp = {...edges, barriers: [...edges.barriers, barrier(line(20, 260, 400), {traffic: 1})]};
	const [plate] = run({edges: ramp, signs: [{x: 200, z: 7.5, sign: [0, 0, 0, 1, 0, 0]}]}).filter(({model}) => model === 'signGreenExit');

	expect([plate.x, plate.z]).toEqual([264, 20]);
});

it('needs no left edge for what stands on the right', () => {
	const open = {...edges, shoulders: edges.shoulders.filter(({side}) => side === 1)};
	const at = {x: 200, z: 7.5};

	expect(count(run({edges: open, signs: [{...at, sign: [0, 0, 0, 2, 0, 23]}]}), 'kilometrePlate')).toBe(1);
	expect(count(run({edges: open, signs: [{...at, sign: [0, 0, 0, 0, 0, 0, 1000, 1, 3]}]}), 'signCantilever')).toBe(1);
});

it('leaves out what has no road beside it, and what does not fit below a bridge', () => {
	expect(run({signs: [{x: 200, z: 300, sign: [0, 0, 0, 2, 0, 23]}]}).some(({model}) => model === 'kilometrePlate')).toBe(false);

	const over = {ax: -100, ay: 16, az: 7, bx: 500, by: 16, bz: 7, half: 40, riseA: 0, riseB: 0, groundA: 10, groundB: 10, flags: 0};
	const stands = run({decks: getMapmoor().createDeckIndex({segments: [over]}), signs: [{x: 200, z: 7.5, sign: [0, 0, 0, 0, 0, 0, 1000, 1, 3]}], junctions: [{x: 200, z: 0}]});

	expect(count(stands, 'gantryLeg') + count(stands, 'signCantilever') + count(stands, 'highwayLampDouble')).toBe(0);
});

it('has lamps in the middle near a ramp, at the same places whichever tiles are there', () => {
	const junctions = [{x: 200, z: 0}];
	const places = (stands: HighwayStand[]): number[] => stands.filter(({model}) => model === 'highwayLampDouble').map(({x}) => x);
	const all = places(run({junctions}));

	expect(all.length).toBeGreaterThan(8);
	expect(count(run({junctions}), 'highwayLamp')).toBe(0);
	expect(run().some(({model}) => model.startsWith('highwayLamp'))).toBe(false);

	const half = {...edges, barriers: edges.barriers.map(({points, ...more}) => ({...more, points: points.filter(([x]) => x >= 100)}))};

	expect(places(run({junctions, edges: half}))).toEqual(all.filter(x => x > 100));
});
