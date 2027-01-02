import HighwayClearing from "./highwayClearing";
import type GroundHeights from "./GroundHeights";
import type {EdgePoint, MotorwayEdges} from "../../../mapmoor/motorways";

const line = (z: number, from: number): EdgePoint[] => Array.from({length: 51}, (_, i): EdgePoint => [1e6 + from + i * 4, 5, 2e6 + z]);
const edgesAt = (from: number): MotorwayEdges => ({
	decks: [], barriers: [{kind: 'outer', isMedian: false, isShared: false, traffic: -1, points: line(3.3, from)}],
	shoulders: [{kind: 'outer', isBridge: false, side: 1, road: line(0, from), line: line(0, from), edge: line(3, from)}]
});

it('keeps plants off the shoulder and the barrier, and has them planted anew only for what is near', () => {
	let isCleared: (x: number, z: number, room: number) => boolean = null;
	const heights = {cutVersion: 0, addClearing: (ask: typeof isCleared): void => void (isCleared = ask)};
	const clearing = new HighwayClearing(heights as unknown as GroundHeights);
	const camera = {x: 1e6, z: 2e6};
	const fill = (from: number): void => {
		[...clearing.fill(edgesAt(from))].forEach(() => undefined);
		clearing.update(1, camera);
		clearing.update(10, camera);
	};

	fill(0);
	expect(heights.cutVersion).toBe(1);
	expect([-3, 0, 1.5, 3, 3.9, 8].map(z => isCleared(1e6 + 101, 2e6 + z, 0))).toEqual([false, true, true, true, true, false]);

	// the same again, and then a stretch far ahead
	fill(0);
	expect(heights.cutVersion).toBe(1);

	const more = edgesAt(0);
	more.shoulders.push(edgesAt(2000).shoulders[0]);
	[...clearing.fill(more)].forEach(() => undefined);
	clearing.update(10, camera);
	expect(heights.cutVersion).toBe(1);
	expect(isCleared(1e6 + 2101, 2e6 + 3, 0)).toBe(true);
});
