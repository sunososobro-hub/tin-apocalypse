import addShoulders, {ShoulderShape} from "./highwayShoulders";
import type {EdgePoint, Shoulder} from "../../../mapmoor/motorways";

const line = (z: number): EdgePoint[] => [[0, 1, z], [4, 1, z], [8, 1, z]];
const create = (side: 1 | -1, isBridge: boolean = false, more: Partial<Shoulder> = {}): ShoulderShape => {
	const shape: ShoulderShape = {pavement: [], paint: []};
	const shoulder: Shoulder = {kind: 'outer', isBridge, side, road: line(0), line: line(0.1 * side), edge: line(3 * side), ...more};

	[...addShoulders(shape, [shoulder], {scale: 1, lift: 0.1, origin: {x: 0, z: 0}, isNear: () => true, getGround: x => 1 + Math.abs(Math.sin(x)) / 5})].forEach(() => undefined);

	return shape;
};
/** Up is over 0 for what is seen from above */
const getUp = (positions: number[]): number[] => Array.from({length: positions.length / 9}, (_, i) => {
	const [ax, , az, bx, , bz, cx, , cz] = positions.slice(i * 9, i * 9 + 9);

	return (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
});

it.each([1, -1] as const)('lies on the land and is seen from above on side %i', side => {
	const {pavement, paint} = create(side);

	expect(pavement.length).toBeGreaterThan(0);
	expect(getUp(pavement).every(up => up > 0)).toBe(true);

	// over the land everywhere, also between the points of the line
	for (let i = 0; i < pavement.length; i += 3) {
		expect(pavement[i + 1]).toBeCloseTo(1 + Math.abs(Math.sin(pavement[i])) / 5 + 0.05);
	}

	// the road has that line already
	expect(paint).toEqual([]);
});

it('paints the line where the road is wider than it was, and has the pavement on a bridge from the deck', () => {
	const {pavement, paint} = create(1, true, {line: line(1)});

	expect(pavement).toEqual([]);
	expect(paint.length).toBe(2 * 18);
	expect(getUp(paint).every(up => up > 0)).toBe(true);
});
