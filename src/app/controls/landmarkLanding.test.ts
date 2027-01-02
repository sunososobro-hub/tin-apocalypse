import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import FreeControlsNavigator from "~/app/controls/FreeControlsNavigator";
import WalkCollision, {CollisionTile} from "~/app/controls/WalkCollision";
import {Landmarks} from "~/app/world/landmarks/list";
import {createSite, getName} from "~/app/world/landmarks/outlines";
import {createDriveState} from "~/app/vehicles/drive";
import getVehicleSpec from "~/app/vehicles/specs";
import type {Site} from "~/app/world/landmarks/site";
import PerspectiveCamera from "~/lib/core/PerspectiveCamera";
import {LineLandmarks, readShapes} from "~/lib/scenery/landmarks";

// Nobody comes down inside a landmark, whether its walls are there, come later or never (#1459)

jest.mock('~/resources/config.json', () => {
	const config = jest.requireActual('../../resources/config.json');

	// some take all of it and some its default
	return {...config, __esModule: true, default: config};
});

const TileSize = 611.5;
const Radius = 0.4;
/** As three/landmarks.ts has it: walls up to there, and no roof */
const Height = 6;

interface Place {name: string; site: Site; walls: CollisionTile}

const toSolid = (x: number, z: number, corners: number[]): CollisionTile => ({
	position: {x: x - TileSize / 2, z: z - TileSize / 2},
	extrudedMesh: {positions: new Float32Array(corners.map((value, i) => i % 3 === 1 ? value : value + TileSize / 2))},
	instanceBuffers: new Map()
});

// the real models are never in a test: walls a meter inside their outline
const four = Landmarks.map(({files, center}): Place => {
	const name = getName(files.near);
	const site = createSite(name, center.lat, center.lon);
	const inner = site.rings.flatMap(ring => {
		const corners = ring.map(([x, z]) => {
			const share = 1 - 1 / Math.hypot(x - site.x, z - site.z);

			return [(x - site.x) * share, (z - site.z) * share];
		});

		return corners.flatMap(([ax, az], i) => {
			const [bx, bz] = corners[(i + 1) % corners.length];

			return [ax, 0, az, bx, 0, bz, bx, Height, bz, ax, 0, az, bx, Height, bz, ax, Height, az];
		});
	});

	return {name, site, walls: toSolid(site.x, site.z, inner)};
});
// what three/train/landmarks.ts makes walls of
const beside = LineLandmarks.filter(({solid}) => solid).map(({name, lat, lon}): Place => {
	const data = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, `../../resources/landmarks/${name}.bin.gz`)));
	const {position} = readShapes(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
	const site = createSite(name, lat, lon);
	const scale = 1 / Math.cos(lat * Math.PI / 180);
	const corners: number[] = [];

	for (let i = 0; i < position.length; i += 9) {
		const heights = [position[i + 1], position[i + 4], position[i + 7]];

		if (Math.min(...heights) <= 2 && Math.max(...heights) >= 0.4) {
			corners.push(...Array.from(position.subarray(i, i + 9), value => value * scale));
		}
	}

	return {name, site, walls: toSolid(site.x, site.z, corners)};
});
const places = [...four, ...beside].map((place): [string, Place] => [place.name, place]);

const town = (site: Site): CollisionTile => ({
	position: {x: site.x - TileSize / 2, z: site.z - TileSize / 2}, extrudedMesh: {positions: new Float32Array(0)}, instanceBuffers: new Map()
});

beforeAll(() => {
	// what is spread over frames is done in one, however slow the machine is
	jest.spyOn(performance, 'now').mockReturnValue(0);
	const nothing = (): void => undefined;

	(global as any).window = {addEventListener: nothing, matchMedia: (): object => ({matches: false}), location: {search: ''}};
	(global as any).document = {addEventListener: nothing, activeElement: {attributes: {getNamedItem: (): null => null}}};
	(global as any).HTMLInputElement = (global as any).HTMLTextAreaElement = class {};
});
afterAll(() => {
	jest.restoreAllMocks();

	for (const name of ['window', 'document', 'HTMLInputElement', 'HTMLTextAreaElement']) {
		delete (global as any)[name];
	}
});

function createGame({site}: Place, land: number = 0): {navigator: FreeControlsNavigator; collision: WalkCollision; run: (frames: number) => void} {
	const collision = new WalkCollision(() => [town(site)], TileSize);
	const camera = new PerspectiveCamera({fov: 60, near: 0.1, far: 1000, aspect: 1});
	const navigator = new FreeControlsNavigator(
		{addEventListener: (): void => undefined, style: {}} as any, camera, {getHeightGlobalInterpolated: (): number => land} as any, collision, {getNear: (): [] => []} as any
	);

	collision.sites?.push(site);
	navigator.enable();

	return {navigator, collision, run: (frames): void => {
		for (let i = 0; i < frames; i++) {
			navigator.update(1 / 30);
		}
	}};
}

/** Whether somebody who walks straight on gets 20 m from there and out of the landmark, in any of 16 directions */
const canLeave = (collision: WalkCollision, x: number, z: number, feet: number = 0): boolean => Array.from({length: 16}, (_, i) => i / 8 * Math.PI).some(angle => {
	let at = {x, z};

	for (let i = 0; i < 400 && Math.hypot(at.x - x, at.z - z) < 30; i++) {
		at = collision.push(at.x + Math.cos(angle) * 0.1, at.z + Math.sin(angle) * 0.1, feet, Radius);
	}

	return Math.hypot(at.x - x, at.z - z) >= 22 && !collision.getSite(at.x, at.z);
});

/** From the middle of it, and from four places around that */
const starts = ({reach}: Site): number[][] => [[0, 0], ...[0, 1, 2, 3].map(i => [Math.cos(i * 1.57 + 0.4) * reach * 0.45, Math.sin(i * 1.57 + 0.4) * reach * 0.45])];

describe.each(places)('%s', (name, place) => {
	const {site, walls} = place;

	test.each(['never', 'later', 'first'])('one comes down outside when its walls come: %s', when => {
		for (const [dx, dz] of starts(site)) {
			const {navigator, collision, run} = createGame(place);

			if (when === 'first') {
				collision.solids.push(walls);
			}

			navigator.walkTo(site.x + dx, site.z + dz);
			run(40);
			expect(navigator.walkState).toBe('walking');

			const landed = navigator.eye;

			if (when === 'later') {
				collision.solids.push(walls);
				run(40);
				// it was a good place already: nobody is moved about
				expect(Math.hypot(navigator.eye.x - landed.x, navigator.eye.z - landed.z)).toBeLessThan(0.1);
			}

			collision.solids.includes(walls) || collision.solids.push(walls);
			expect(canLeave(collision, navigator.eye.x, navigator.eye.z)).toBe(true);
			expect(collision.getSite(navigator.eye.x, navigator.eye.z)).toBeNull();
		}
	});

	// a landmark stands on the land below its middle: elsewhere that is lower than the foot of its walls
	test.each([
		['walk', 0], ['scooter', 0], ['car', 0], ['walk', -1.2], ['car', -1.2]
	] as const)('who is in there when the walls come is put outside, %s, land at %d m', (how, land) => {
		const {navigator, collision, run} = createGame(place, land);

		// before there was anything: where the old landing put them
		const sites = collision.sites.splice(0);

		navigator.walkTo(site.x, site.z);
		run(40);
		expect(Math.hypot(navigator.eye.x - site.x, navigator.eye.z - site.z)).toBeLessThan(1);
		collision.sites.push(...sites);

		const state = createDriveState({x: site.x, z: site.z, heading: 0});

		if (how !== 'walk') {
			navigator.getIn({state, spec: getVehicleSpec(how, 0), scale: 1, depth: () => 0});
		}

		collision.solids.push(walls);

		const wasShutIn = !canLeave(collision, site.x, site.z, land);

		// one walks out under the wheel
		expect(wasShutIn).toBe(name !== 'yuanshan_wheel');
		run(120);

		const at = how === 'walk' ? navigator.eye : state;

		expect(collision.getSite(at.x, at.z) === null).toBe(wasShutIn);
		expect(canLeave(collision, at.x, at.z, land)).toBe(true);
	});
});

it('leaves who can walk off alone: on the steps of a landmark, under its eaves', () => {
	const place = four[0];
	const {site, walls} = place;
	const {navigator, collision, run} = createGame(place);
	const [x, z] = [site.x + 30, site.z + 30];
	const sites = collision.sites.splice(0);

	navigator.walkTo(x, z);
	run(40);
	collision.sites.push(...sites);

	// one wall of it is missing: there is a way
		collision.solids.push({...walls, extrudedMesh: {positions: walls.extrudedMesh.positions.slice(18)}});
	run(120);
	expect(Math.hypot(navigator.eye.x - x, navigator.eye.z - z)).toBeLessThan(0.1);
});

it('finds the same place as ever where there is no landmark', () => {
	const house = {...town(four[0].site), extrudedMesh: {positions: new Float32Array([290, 5, 290, 320, 5, 290, 290, 5, 320, 320, 5, 290, 320, 5, 320, 290, 5, 320])}};
	const [x, z] = [house.position.x + 305, house.position.z + 300];
	const find = (sites: Site[]): object => {
		const collision = new WalkCollision(() => [house], TileSize);

		collision.sites.push(...sites);

		return collision.findOutdoors(x, z, () => 0, Radius);
	};

	expect(find([beside[0].site])).toEqual(find([]));
	expect(find([])).not.toBeNull();
});
