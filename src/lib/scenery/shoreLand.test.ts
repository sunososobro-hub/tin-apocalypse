import {finish} from "~/lib/steps";
import {readShoreLand, ShoreAround, ShoreCell, ShoreLand, ShoreRules, ShoreSquares, workShoreLand} from "~/lib/scenery/shoreLand";
import {SeaConfig} from "~/lib/scenery/seaState";

const {bed, rise, calm, runUp} = SeaConfig.surf;
const Rules: ShoreRules = {bed, rise, calm, runUp};
/** The sea is in the west (z below 0), the land rises to the east */
const coast: ShoreAround = {
	isSea: (_, z) => z < 0, isBelowWall: () => false, getLand: (_, z) => z < 0 ? -0.15 : z * 0.2, isHard: () => false, walls: [], getFloor: () => null, scale: 1
};
const work = (around: Partial<ShoreAround> = {}, center = {x: 0, z: 0}): ShoreLand => finish(workShoreLand(center, {...coast, ...around}, Rules));

test('the ground goes down from the edge of the water, without a step', () => {
	const land = work();

	expect(land.hasBeach).toBe(true);
	expect(readShoreLand(land, 3, 10)).toBeCloseTo(2, 5);

	let last = readShoreLand(land, 0, 12);

	for (let z = 12; z > -60; z -= 0.5) {
		const height = readShoreLand(land, 0, z);

		expect(height).toBeLessThanOrEqual(last + 1e-4);
		expect(last - height).toBeLessThan(0.35);
		last = height;
	}

	expect(readShoreLand(land, 0, -20)).toBeCloseTo(-3, 0);
});

test('what is drawn goes down as far as the waves run, and only in the water', () => {
	const {ground, room, beach} = work();
	const side = ShoreSquares + 1;

	for (let i = 0; i < ground.length; i++) {
		const z = (i % side - ShoreSquares / 2) * ShoreCell;

		expect(ground[i] + room[i]).toBeCloseTo(coast.getLand(0, z), 4);

		if (z > ShoreCell) {
			expect(room[i]).toBe(0);
		}

		if (z < -ShoreCell) {
			expect(beach[i]).toBe(ground[i]);
		}
	}
});

test('flat land is not flooded: the waves run as if it rose, and are drawn on it', () => {
	const {ground, beach} = work({getLand: (_, z) => z < 0 ? -0.15 : 0});
	const at = (z: number): number => (ShoreSquares / 2) * (ShoreSquares + 1) + ShoreSquares / 2 + Math.round(z / ShoreCell);

	expect(ground[at(10)]).toBe(0);
	expect(beach[at(10)]).toBeGreaterThan(0.9);
	expect(beach[at(10)]).toBeLessThan(1.5);
});

test('roads, houses and walls stop it, and so does land far behind', () => {
	const land = work({isHard: (_, z) => z > 6 && z < 8, walls: [[-20, 3, -10, 3]]});

	expect(readShoreLand(land, 0, 5)).toBeCloseTo(1, 5);
	expect(readShoreLand(land, 0, 7)).toBeGreaterThan(3);
	expect(readShoreLand(land, -15, 3)).toBeGreaterThan(3);
	expect(readShoreLand(land, 0, runUp + 2)).toBeGreaterThan(5);
});

test('there is no surf along a quay, and none where nobody knows what is there', () => {
	const quay = work({isBelowWall: (_, z) => z > -3});

	expect(quay.hasBeach).toBe(false);
	// out of its reach: all of that is the sea's
	expect(readShoreLand(quay, 0, -2)).toBe(-40);

	const [x0, z0] = [ShoreCell * ShoreSquares, 0];

	expect(readShoreLand(quay, x0, z0)).toBeNaN();
	expect(work({isSea: () => null}).hasBeach).toBe(false);
});

test('a place keeps its heights when the square moves with the player', () => {
	const around: Partial<ShoreAround> = {isSea: (x, z) => z < 6 * Math.sin(x / 20), getLand: (x, z) => Math.max(-0.15, (z - 6 * Math.sin(x / 20)) * 0.2)};
	const [here, there] = [work(around), work(around, {x: 23, z: 11})];

	for (let x = -20; x < 40; x += 3.3) {
		for (let z = -20; z < 30; z += 3.7) {
			expect(readShoreLand(there, x, z)).toBeCloseTo(readShoreLand(here, x, z), 4);
		}
	}
});
