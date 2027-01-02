import * as THREE from 'three/webgpu';
import ResourceLoader from "~/app/world/ResourceLoader";
import ControlsSystem from "~/app/systems/ControlsSystem";
import TerrainSystem from "~/app/systems/TerrainSystem";
import TileSystem from "~/app/systems/TileSystem";
import Config from "~/app/Config";
import MathUtils from "~/lib/math/MathUtils";
import getMapmoor, {onMapmoor} from "~/lib/mapmoor";
import type {BridgeRules, BridgeSegment, DeckIndex} from "../../../mapmoor/bridges";
import type {MotorwayEdges} from "../../../mapmoor/motorways";
import clearDecks, {Underpass} from "~/app/world/train/clearDecks";
import hangDeck, {HungModels, HungShape, loadHungModels} from "~/app/three/suspension";
import {getFootbridgeRules, getRoadBridgeRules} from "~/app/world/bridgeRules";
import type Tile from "~/app/objects/Tile";
import {unpackRoads} from "~/lib/game/traffic";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import config from "~/resources/config.json";
import {Dressed, getOwnDecks, getPlace, LineLandmark, LineLandmarks} from "~/lib/scenery/landmarks";
import {MaterialNumbers} from "~/lib/tile-processing/tile3d/materialNumbers";
import {DeckLift, FootSlab as FootSlabSize, RoadSlab} from "~/app/three/deckSizes";
import addShoulders, {ShoulderShape} from "~/app/three/highwayShoulders";
import {ProjectedTextures} from "~/lib/tile-processing/tile3d/textures";

// Decks, railings and piers of the bridges (#686). Built here and not with the tiles: a bridge runs over many of them.
// Which roads and paths have one is said in the tiles; that and how high the decks are is mapmoor's (docs/bridges.md there). The switches are
// in `bridgeRules.ts`

/** Meters around the camera whose bridges have piers. The decks are there as far as the map: nothing lies on the ground below them */
const Within = 1500;
/** The same of the railings: most of the triangles, and further away less than a pixel */
const RailsWithin = 600;
/** The barriers and shoulders of freeways (#1440): further out their decks are as the map has them, with no railing that could be seen */
const HighwaysWithin = 1800;
/** Meters of concrete beyond the pavement of a freeway on a bridge, which goes below its barrier (mapmoor's `edge`) */
const BarrierFoot = 0.08;
/** Meters the pavement of a shoulder goes below the edge of the road beside it: no light comes through between them */
const Seam = 0.06;
/** So high that nobody gets over a barrier of a freeway. Meters */
const BarrierWall = 0.95;
/** Meters the camera goes until that is looked at again */
const Stride = 200;
/** Decks made between two looks at the time */
const Many = 40;
/** Seconds between two looks for new tiles or heights */
const Every = 1;
const Slab = RoadSlab;
/** The concrete under the railing of a road */
const Parapet = 0.35;
const PierHalf = 0.9;
const ParapetHalf = 0.1;
/** Under a road nearer to the ground than this there is no way through */
const SolidBelow = 2;
/** The same of a footbridge, in meters. `RailFrom`: somebody would fall that far without a railing */
const FootSlab = FootSlabSize;
const RailHeight = 1.1;
const RailFrom = 0.6;
const HandrailHalf = 0.05;
const PostHalf = 0.15;
/** Higher than this over the ground a footbridge stands on piers, and over water on none: the big ones hang */
const LowDeck = 3;
/** Decks lie a little above the ground where the ramp begins, so that neither shows through the other */
const Lift = DeckLift;
/** Meters: the end of a hanging bridge this near to the ground is a bank */
const BankHeight = 0.3;
/** Meters: decks of our own this near to each other are one floor, and that far past the end of one there has to be another */
const Touching = 0.1;
const EndReach = 1;
/** Seconds before models that did not come are asked for again */
const RetryAfter = 30;

/** `size`: meters one picture covers */
interface Shape {positions: number[]; uvs: number[]; size: number}

/** What it is made of: the picture, its color and size. The railing is seen through */
const Looks = {
	walk: {picture: 'pavementDiffuse', color: 0xffffff, size: 3},
	stone: {picture: 'concreteDiffuse', color: 0xdddddd, size: 6},
	wood: {picture: 'woodRoadDiffuse', color: 0xb9b2a8, size: 2.4},
	rail: {picture: 'metalFenceDiffuse', color: 0xffffff, size: 1.8},
	/** Towers and cables, which bring their own colors */
	hung: {picture: 'concreteDiffuse', color: 0xffffff, size: 1}
};
type Look = keyof typeof Looks;
const LookNames = Object.keys(Looks) as Look[];

/** Two triangles; u and v in meters, seen from the side that goes round counterclockwise */
function addQuad(shape: Shape, corners: number[][], uv: number[][]): void {
	for (const i of [0, 1, 2, 0, 2, 3]) {
		shape.positions.push(...corners[i]);
		shape.uvs.push(uv[i][0] / shape.size, uv[i][1] / shape.size);
	}
}

function createMaterial(look: Look, images: Map<string, HTMLImageElement>): any {
	const {picture, color} = Looks[look];
	const map = new THREE.Texture(images.get(picture) ?? ResourceLoader.get(picture));

	map.colorSpace = THREE.SRGBColorSpace;
	map.wrapS = map.wrapT = THREE.RepeatWrapping;
	map.anisotropy = 4;
	map.needsUpdate = true;

	return new THREE.MeshStandardNodeMaterial({
		map, color, roughness: 0.95, side: THREE.DoubleSide, alphaTest: look === 'rail' ? 0.4 : 0, vertexColors: look === 'hung'
	});
}

/** The streets on the ground, to be asked whether one is at a place */
const getStreets = (tiles: Tile[]): DeckIndex => getMapmoor().createDeckIndex({segments: tiles.flatMap(({roads, position}) =>
	unpackRoads(roads, position.x, position.z).filter(({isBridge}) => !isBridge).flatMap(({points, half}) => points.slice(1).map(([bx, bz], i) => ({
		ax: points[i][0], ay: 0, az: points[i][1], bx, by: 0, bz, half, riseA: 0, riseB: 0, groundA: 0, groundB: 0, flags: 0
	})))
)});

export default function createBridges(context: ThreeContext): ThreePart {
	const roadRules = getRoadBridgeRules(location.search);
	const footRules = getFootbridgeRules(location.search);
	const highwayRules = roadRules?.motorways ?? null;

	if (!roadRules && !footRules) {
		return {};
	}

	const {systemManager} = context;
	const group = new THREE.Group();
	const materials: Map<Look, any> = new Map();
	// A phone keeps no picture once it has been handed out: whoever wants it has to be there before it comes
	const images: Map<string, HTMLImageElement> = new Map();
	/** Null until the map code has come, as the first tile does after it */
	let index: DeckIndex = null;
	let walls: any[] = [];
	let signature = '';
	let shape = '';
	let roadMaterial: any = null;
	let shoulderMaterials: {pavement: any; paint: any} = null;
	let wait = 0;
	let isListening = false;
	/** A city has too many decks for one frame */
	let isBusy = false;
	/** Only asked for where a bridge hangs */
	let hungModels: HungModels = null;
	let isAsking = false;

	context.world.add(group);
	onMapmoor(map => {
		index = map.createDeckIndex();
	});

	for (const look of LookNames.filter(name => name === 'stone' || name === 'rail' || (name === 'walk' ? roadRules : footRules))) {
		const {picture} = Looks[look];

		ResourceLoader.onImageLoad(picture, image => {
			images.set(picture, image);

			const map = materials.get(look)?.map;

			if (map) {
				map.dispose();
				map.image = image;
				map.needsUpdate = true;
			}
		}, true);
	}

	const askForHungModels = (): void => {
		if (isAsking) {
			return;
		}

		isAsking = true;
		loadHungModels().then(models => {
			hungModels = models;
			signature = shape = '';
		}).catch(e => {
			console.error('Could not load the towers of a bridge', e);
			setTimeout(() => {
				isAsking = false;
				signature = shape = '';
			}, RetryAfter * 1000);
		});
	};

	/** The landmarks with decks of their own (#1356), as far off as they are seen */
	const ownLandmarks = roadRules?.own.length ? LineLandmarks.filter(({decks}) => decks) : [];
	const getOwn = (camera: {x: number; z: number}): LineLandmark[] => ownLandmarks.filter(landmark => {
		const {x, z, scale} = getPlace(landmark);

		return Math.hypot(camera.x - x, camera.z - z) < landmark.within * scale;
	});

	/**
	 * @param dressed decks that have their shapes from elsewhere: only the road on them is drawn here, and nobody gets over their edges
	 * @param camera beyond `Within` from there only the decks are made
	 */
	const build = function *(
		segments: BridgeSegment[], dressed: Set<BridgeSegment>, scale: number, camera: {x: number; z: number}, streets: DeckIndex,
		getGround: (x: number, z: number) => number | null, edges: MotorwayEdges | null
	): Generator<void> {
		const collision = systemManager.getSystem(ControlsSystem).collision;
		const {createDeckIndex, getBridgeMarks, getDeckEdge, getDeckOuterEdge, getDeckWalk, getHungDecks, getParapetSpans, getRailSpan} = getMapmoor();
		const marks = getBridgeMarks();
		const decks = createDeckIndex({segments, scale});
		const origin = {x: segments[0]?.ax ?? 0, z: segments[0]?.az ?? 0};
		const meshes: any[] = [];
		const shapes = Object.fromEntries(LookNames.map(name => [name, {positions: [], uvs: [], size: Looks[name].size}])) as Record<Look, Shape>;
		const {stone, walk} = shapes;
		// U says what lanes it has and V goes by 12 m, as on the ground
		const road = {positions: [] as number[], uvs: [] as number[], size: 1, kinds: [] as number[]};
		// the grid of walls is one tile wide: the railings go by tile
		const parapets: Map<string, number[]> = new Map();
		const size = Config.TileSize;
		const at = (x: number, y: number, z: number): number[] => [x - origin.x, y, z - origin.z];
		const isNear = (x: number, z: number, reach: number = Within): boolean => Math.hypot(x - camera.x, z - camera.z) < reach * scale;
		/** Meters of all decks so far, and up to where they have their piers */
		let [run, carried] = [0, 0];

		/** From a place on the edge of a deck to the next, so high that nobody gets over it */
		const addWall = ([px0, y0, pz0]: number[], [px1, y1, pz1]: number[], top: number): void => {
			const cx = Math.floor((px0 + px1) / 2 / size) * size;
			const cz = Math.floor((pz0 + pz1) / 2 / size) * size;
			const key = `${cx} ${cz}`;

			if (!parapets.has(key)) {
				parapets.set(key, []);
			}

			for (const [x, y, z] of [[px0, y0, pz0], [px1, y1, pz1], [px1, y1 + top, pz1], [px0, y0, pz0], [px1, y1 + top, pz1], [px0, y0 + top, pz0]]) {
				parapets.get(key).push(x - cx, y, z - cz);
			}
		};

		/** Four sides from below the ground up to the deck */
		const addPier = (px: number, pz: number, ground: number, top: number, half: number): void => {
			const r = half * scale;
			const way = context.underpass?.road.at(px, pz, r);

			// none where the train goes, unless the pier ends below the track
			if (way && top > way.from) {
				return;
			}

			const ring = [[-r, -r], [r, -r], [r, r], [-r, r]];

			ring.forEach(([dx, dz], i) => {
				const [ex, ez] = ring[(i + 1) % 4];

				addQuad(stone, [at(px + dx, ground - 3 * scale, pz + dz), at(px + ex, ground - 3 * scale, pz + ez), at(px + ex, top, pz + ez), at(px + dx, top, pz + dz)],
					[[0, 0], [half * 2, 0], [half * 2, (top - ground) / scale], [0, (top - ground) / scale]]);
			});
		};

		/** Bars that are seen through and a handrail, along one edge of a deck from a to b where somebody would fall. `foot`: meters of concrete below */
		const addRailing = (
			segment: BridgeSegment, side: number, [a, b]: number[][], isWet: boolean, solid: Shape, foot: number, isSeen: boolean = true
		): void => {
			const {ax, ay, az, bx, by, bz, groundA, groundB} = segment;
			const rail = isWet ? [0, 1] : getRailSpan(ay - groundA, by - groundB, RailFrom * scale);
			const length = Math.hypot(bx - ax, bz - az);
			const along = length / scale;
			const [outX, outZ] = [(bz - az) / length * scale, -(bx - ax) / length * scale];
			/** A beam on the line from low to high: its top, and its two sides `deep` down */
			const addBeam = (low: number[], high: number[], v0: number, v1: number, half: number, deep: number): void => {
				const beam = [low, high].flatMap(([x, y, z]) => [1, -1].map(d => [x + outX * half * d, y, z + outZ * half * d]));

				addQuad(solid, [beam[0], beam[1], beam[3], beam[2]], [[v0, 0], [v0, half * 2], [v1, half * 2], [v1, 0]]);

				for (const edge of [0, 1]) {
					const [c, d] = [beam[edge], beam[edge + 2]];

					addQuad(solid, [[c[0], c[1] - deep * scale, c[2]], [d[0], d[1] - deep * scale, d[2]], d, c], [[v0, 0], [v1, 0], [v1, deep], [v0, deep]]);
				}
			};

			// none where another deck joins
			for (const [start, end] of rail ? getParapetSpans(decks, segment, side, scale) : []) {
				const middle = (start + end) / 2;

				// our own lie edge to edge where one goes from one to the other
				if (!isSeen && decks.isCovered(a[0] + (b[0] - a[0]) * middle + origin.x, a[2] + (b[2] - a[2]) * middle + origin.z, segment, -Touching * scale, ay + (by - ay) * middle, scale)) {
					continue;
				}

				const [from, to] = [Math.max(start, rail[0]), Math.min(end, rail[1])];

				if (from >= to) {
					continue;
				}

				const [low, high] = [from, to].map(t => a.map((v, i) => v + (b[i] - v) * t));
				const [v0, v1] = [from, to].map(t => run / scale + along * t);
				const raise = ([x, y, z]: number[], by: number): number[] => [x, y + by * scale, z];

				addWall([low[0] + origin.x, low[1], low[2] + origin.z], [high[0] + origin.x, high[1], high[2] + origin.z], RailHeight * scale);

				if (!isSeen) {
					continue;
				}

				if (foot) {
					addBeam(raise(low, foot), raise(high, foot), v0, v1, ParapetHalf, foot);
				}

				addQuad(shapes.rail, [raise(low, foot), raise(high, foot), raise(high, RailHeight), raise(low, RailHeight)],
					[[v0, 0], [v1, 0], [v1, Looks.rail.size], [v0, Looks.rail.size]]);
				// The bars are too thin to be seen from afar, the handrail on them is not
				addBeam(raise(low, RailHeight), raise(high, RailHeight), v0, v1, HandrailHalf, HandrailHalf);
			}
		};

		/** Nobody walks off a deck of our own where it ends high up: what the map has there may be narrower than it */
		const addEndWalls = (segment: BridgeSegment): void => {
			const {ax, ay, az, bx, by, bz, half, groundA, groundB} = segment;
			const length = Math.hypot(bx - ax, bz - az);
			const [alongX, alongZ] = [(bx - ax) / length, (bz - az) / length];
			const count = Math.ceil(half * 2 / scale);
			const [left, right] = [-1, 1].map(side => getDeckEdge(segment, side));

			for (const [end, x, y, z, ground, way] of [[0, ax, ay, az, groundA, -1], [1, bx, by, bz, groundB, 1]]) {
				if (y - ground < RailFrom * scale) {
					continue;
				}

				for (let i = 0; i < count; i++) {
					const [from, to] = [i, i + 1].map(k => [0, 1].map(v => left[end][v] + (right[end][v] - left[end][v]) * k / count));
					const beyond = [(from[0] + to[0]) / 2 + x + alongX * way * EndReach * scale, (from[1] + to[1]) / 2 + z + alongZ * way * EndReach * scale];

					if (!decks.isCovered(beyond[0], beyond[1], segment, 0, y, scale)) {
						addWall([x + from[0], y, z + from[1]], [x + to[0], y, z + to[1]], RailHeight * scale);
					}
				}
			}
		};

		const addFootbridge = (segment: BridgeSegment): void => {
			const {ax, ay, az, bx, by, bz, half, flags, groundA, groundB} = segment;
			const length = Math.hypot(bx - ax, bz - az);
			const [ya, yb] = [ay + Lift * scale, by + Lift * scale];
			const slab = FootSlab * scale;
			const [u0, u1, wide] = [run / scale, (run + length) / scale, half * 2 / scale];
			const deck = shapes[flags & marks.wood ? 'wood' : flags & marks.beside ? 'walk' : 'stone'];
			const [right, left] = [1, -1].map(side => {
				const [[sax, saz], [sbx, sbz]] = getDeckEdge(segment, side);

				return [at(ax + sax, ya, az + saz), at(bx + sbx, yb, bz + sbz)];
			});
			const lower = ([x, y, z]: number[]): number[] => [x, y - slab, z];
			const solid = deck === walk ? stone : deck;

			// The planks lie across
			addQuad(deck, [left[0], right[0], right[1], left[1]], [[u0, 0], [u0, wide], [u1, wide], [u1, 0]]);

			if (dressed.has(segment)) {
				for (const side of isNear((ax + bx) / 2, (az + bz) / 2, RailsWithin) ? [1, -1] : []) {
					addRailing(segment, side, side === 1 ? right : left, false, solid, 0, false);
				}

				run += length;

				return;
			}

			addQuad(solid, [left[0], left[1], right[1], right[0]].map(lower), [[u0, 0], [u1, 0], [u1, wide], [u0, wide]]);

			const [middleX, middleZ] = [(ax + bx) / 2, (az + bz) / 2];
			const isDetailed = isNear(middleX, middleZ);
			const isWet = isDetailed && collision.isWet(middleX, middleZ);

			for (const side of [1, -1]) {
				const [a, b] = side === 1 ? right : left;

				addQuad(solid, [lower(a), lower(b), b, a], [[u0, 0], [u1, 0], [u1, FootSlab], [u0, FootSlab]]);

				if (isNear(middleX, middleZ, RailsWithin)) {
					addRailing(segment, side, [a, b], isWet, solid, 0);
				}
			}

			const top = (ya + yb) / 2 - slab;
			const ground = (groundA + groundB) / 2;
			const isLow = top - ground < LowDeck * scale;
			const {postEvery, pierEvery} = config.bridges.foot;
			const spacing = (isLow ? postEvery : pierEvery) * scale;

			if (isDetailed && Math.floor(run / spacing) !== Math.floor((run + length) / spacing) && top - ground > 0.2 * scale && (isLow || !isWet) &&
				!(flags & marks.hung && hungModels) &&
				!decks.getHeights(middleX, middleZ, segment).some(h => h < top - scale)) {
				addPier(middleX, middleZ, ground, top, PostHalf * (isLow ? 1 : 2));
			}

			run += length;
		};

		const addRoadBridge = (segment: BridgeSegment): void => {
			const {ax, ay, az, bx, by, bz, half, groundA, groundB, paint} = segment;
			const length = Math.hypot(bx - ax, bz - az);
			const [ya, yb] = [ay + Lift * scale, by + Lift * scale];
			const slab = Slab * scale;
			const [u0, u1] = [run / scale, (run + length) / scale];
			const [middleX, middleZ] = [(ax + bx) / 2, (az + bz) / 2];
			const isDetailed = isNear(middleX, middleZ);
			const isWet = isDetailed && collision.isWet(middleX, middleZ);
			// A ramp is solid until one can walk below it
			const isSolid = !isWet && (ay - groundA + by - groundB) / 2 < SolidBelow * scale;
			const getEnds = (side: number, more: number, lift: number): number[][] => {
				const [[sax, saz], [sbx, sbz]] = getDeckEdge(segment, side, more);

				return [at(ax + sax, ya + lift, az + saz), at(bx + sbx, yb + lift, bz + sbz)];
			};
			const [right, left] = [getEnds(1, 0, 0), getEnds(-1, 0, 0)];
			const outer: number[][][] = [];
			const isPlain = !dressed.has(segment);
			// Its barriers come with the edges of the freeways
			const isFreeway = edges && (segment.flags & (marks.motorway | marks.motorwayLink)) > 0 && isNear(middleX, middleZ, HighwaysWithin - 200);

			addQuad(road, [left[0], right[0], right[1], left[1]],
				[[paint.maxU, u0 / 12], [paint.minU, u0 / 12], [paint.minU, u1 / 12], [paint.maxU, u1 / 12]]);
			road.kinds.push(...new Array<number>(6).fill(paint.material));

			for (const side of [1, -1]) {
				const inner = side === 1 ? right : left;
				const wide = getDeckWalk(segment, side);
				let edge = inner;

				if (isFreeway) {
					const [pavement, rim] = [0, BarrierFoot * scale].map(more => getDeckOuterEdge(segment, side, more).map(([dx, dz], i) => (
						i ? at(bx + dx, yb, bz + dz) : at(ax + dx, ya, az + dz)
					)));

					if (side === 1 ? segment.shoulderRight : segment.shoulderLeft) {
						const below = getEnds(side, -Seam * scale, -Seam * scale / 4);

						// seen from above on either side
						addQuad(road, side === 1 ? [below[0], pavement[0], pavement[1], below[1]] : [pavement[0], below[0], below[1], pavement[1]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
						road.kinds.push(...new Array<number>(6).fill(ProjectedTextures.Asphalt));
					}

					addQuad(stone, [pavement[0], rim[0], rim[1], pavement[1]], [[u0, 0], [u0, BarrierFoot], [u1, BarrierFoot], [u1, 0]]);
					edge = rim;
				}

				if (wide > 0) {
					const kerb = getEnds(side, 0, marks.kerbHeight * scale);

					edge = getEnds(side, wide, marks.kerbHeight * scale);
					addQuad(walk, [kerb[0], edge[0], edge[1], kerb[1]], [[u0, 0], [u0, wide / scale], [u1, wide / scale], [u1, 0]]);
					addQuad(stone, [inner[0], inner[1], kerb[1], kerb[0]], [[u0, 0], [u1, 0], [u1, marks.kerbHeight], [u0, marks.kerbHeight]]);
				}

				const low = [
					[edge[0][0], isSolid ? groundA - scale : ya - slab, edge[0][2]], [edge[1][0], isSolid ? groundB - scale : yb - slab, edge[1][2]]
				];
				const [deepA, deepB] = [0, 1].map(i => (edge[i][1] - low[i][1]) / scale);

				outer.push(low);

				if (isPlain) {
					addQuad(stone, [low[0], low[1], edge[1], edge[0]], [[u0, 0], [u1, 0], [u1, deepB], [u0, deepA]]);
				}

				if (!isFreeway && isNear(middleX, middleZ, RailsWithin)) {
					addRailing(segment, side, edge, isWet, stone, Parapet, isPlain);
				}
			}

			if (isPlain && isDetailed && !isSolid) {
				const wide = Math.hypot(outer[0][0][0] - outer[1][0][0], outer[0][0][2] - outer[1][0][2]) / scale;

				addQuad(stone, [outer[1][0], outer[1][1], outer[0][1], outer[0][0]], [[u0, 0], [u1, 0], [u1, wide], [u0, wide]]);
			}

			run += length;

			const top = (ay + by) / 2 - slab;
			const ground = (groundA + groundB) / 2;

			// At every so many meters, or the next place that is not in the middle of a street or of a deck below
			if (isPlain && isDetailed && run - carried > config.bridges.pierEvery * scale && top - ground > 1.5 * scale &&
				!streets.getHeights(middleX, middleZ).length && !decks.getHeights(middleX, middleZ, segment).some(h => h < top - scale)) {
				carried = run;
				addPier(middleX, middleZ, ground, top, PierHalf);
			}
		};

		yield;

		for (let i = 0; i < segments.length; i++) {
			if (segments[i].flags & marks.foot) {
				addFootbridge(segments[i]);
			} else {
				addRoadBridge(segments[i]);
			}

			if (dressed.has(segments[i]) && isNear(segments[i].ax, segments[i].az, RailsWithin)) {
				addEndWalls(segments[i]);
			}

			if (i % Many === Many - 1) {
				yield;
			}
		}

		const shoulder: ShoulderShape = {pavement: [], paint: []};

		if (edges) {
			yield* addShoulders(shoulder, edges.shoulders, {
				scale, lift: Lift * scale, origin, getGround, isNear: (x, z) => isNear(x, z, RailsWithin)
			});

			for (const {points, kind} of edges.barriers) {
				const top = (kind === 'bridge' ? RailHeight : BarrierWall) * scale;

				points.slice(1).forEach((point, i) => addWall(points[i], point, top));
			}

			yield;
		}

		const hung: HungShape = {positions: shapes.hung.positions, uvs: shapes.hung.uvs, colors: []};
		const near = getHungDecks(segments, BankHeight * scale).filter(({points}) => {
			const [px, , pz] = points[points.length >> 1];

			return isNear(px, pz);
		});

		if (near.length && !hungModels) {
			askForHungModels();
		}

		for (const deck of hungModels ? near : []) {
			const columns = hangDeck(deck, hungModels, hung, scale, getGround);

			// the ground of its banks is still on its way: again when more of it has come
			shape = columns ? shape : '';

			for (const {x, z, bottom, top, half} of columns ?? []) {
				const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + i * half, bottom, z + j * half]);

				ring.forEach((corner, i) => addWall(corner, ring[(i + 1) % 4], top - bottom));
			}

			yield;
		}

		// near the origin, as all the others: the numbers of the map are too big for the graphics card
		for (let i = 0; i < hung.positions.length; i += 3) {
			hung.positions[i] -= origin.x;
			hung.positions[i + 2] -= origin.z;
		}

		const addMesh = (shape: Shape, material: any, hasShadow: boolean, kinds?: number[], colors?: number[]): void => {
			if (!shape.positions.length) {
				return;
			}

			const geometry = new THREE.BufferGeometry();

			geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shape.positions), 3));
			geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(shape.uvs), 2));

			if (colors) {
				geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
			}

			if (kinds) {
				geometry.setAttribute('road', new THREE.BufferAttribute(new Float32Array(kinds), 1));
			}

			geometry.computeVertexNormals();
			geometry.computeBoundingSphere();

			const mesh = new THREE.Mesh(geometry, material);

			mesh.position.set(origin.x, 0, origin.z);
			mesh.castShadow = hasShadow;
			mesh.receiveShadow = true;
			meshes.push(mesh);
		};

		for (const look of LookNames) {
			if (shapes[look].positions.length && !materials.has(look)) {
				materials.set(look, createMaterial(look, images));
				// most pictures of the ground only come once somebody asks for them
				ResourceLoader.request(Looks[look].picture);
			}

			addMesh(shapes[look], materials.get(look), look !== 'rail' && look !== 'walk', undefined, look === 'hung' ? hung.colors : undefined);
			yield;
		}

		if (road.positions.length) {
			roadMaterial ??= context.materials.createDeck();
			// the slab below it throws the shadow
			addMesh(road, roadMaterial, false, road.kinds);
		}

		for (const [name, positions] of Object.entries(shoulder) as [keyof ShoulderShape, number[]][]) {
			shoulderMaterials ??= context.materials.createShoulder();
			addMesh({positions, uvs: new Array<number>(positions.length / 3 * 2).fill(0), size: 1}, shoulderMaterials[name], false,
				new Array<number>(positions.length / 3).fill(name === 'paint' ? ProjectedTextures.RoadPaint : ProjectedTextures.Asphalt));
		}

		// all at once in the place of the old ones
		const before = [...group.children];

		group.clear();
		meshes.forEach(mesh => group.add(mesh));
		before.forEach((mesh: any) => mesh.geometry.dispose());
		index = decks;
		context.highways = edges && {edges, decks, scale, version: (context.highways?.version ?? 0) + 1};
		walls.forEach(wall => collision.solids.splice(collision.solids.indexOf(wall), 1));
		walls = [];

		for (const [key, positions] of parapets) {
			const [x, z] = key.split(' ').map(Number);

			walls.push({position: {x, z}, extrudedMesh: {positions: new Float32Array(positions)}, instanceBuffers: new Map()});
		}

		collision.solids.push(...walls);
	};

	return {
		update(deltaTime: number): void {
			wait -= deltaTime;
			const collision = systemManager.getSystem(ControlsSystem)?.collision;

			if (wait > 0 || isBusy || !collision || !index) {
				return;
			}

			wait = Every;

			const {x, z} = context.camera.position;
			const camera = {x: x + context.pivot.x, z: z + context.pivot.y};
			const scale = MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(camera.x, camera.z).lat);

			if (!isListening) {
				isListening = true;
				collision.addDecks(() => index, Lift * scale);
			}

			const loaded = [...systemManager.getSystem(TileSystem).tiles.values()].filter(tile => tile.extrudedMesh);
			const freeways = highwayRules ? loaded.filter(({motorways, position}) => motorways?.length &&
				Math.hypot(position.x + Config.TileSize / 2 - camera.x, position.z + Config.TileSize / 2 - camera.z) < HighwaysWithin * scale) : [];
			const over = loaded.filter(tile => tile.bridges?.length);
			const terrain = systemManager.getSystem(TerrainSystem);
			const pieces = over.map(tile => ({x: tile.position.x, z: tile.position.z, pieces: tile.bridges}));
			const getKey = (px: number, pz: number): string => `${Math.floor(px / Config.TileSize + 0.001)} ${Math.floor(pz / Config.TileSize + 0.001)}`;
			const there = new Set(loaded.map(tile => getKey(tile.position.x, tile.position.z)));
			const isLoaded = (px: number, pz: number): boolean => there.has(getKey(px, pz));
			// a bridge that ends at the edge of its tile waits for the tile next to it
			const missing = pieces.flatMap(tile => getMapmoor().getBridgePlacesBeyond(tile, scale)).filter(place => !isLoaded(...place)).length;
			const cell = [camera.x, camera.z].map(v => Math.round(v / scale / Stride)).join();
			const own = getOwn(camera);
			const now = over.map(tile => tile.localId).join() + ` ${freeways.map(tile => tile.localId).join()} ${missing} ${cell}` +
				` ${own.map(({name}) => `${name}${Dressed.has(name)}`).join()} ${terrain.areaLoaders.height0.loadedCount} ${terrain.areaLoaders.height1.loadedCount} ${context.underpass?.version() ?? 0}`;

			if (now === signature || !over.length && !freeways.length && !own.length && !index.segments.length && !context.highways) {
				return;
			}

			signature = now;

			const getGround = (px: number, pz: number): number | null => terrain.terrainHeightProvider.getHeightGlobalInterpolated(px, pz, true);
			const streets = over.filter(tile => Math.hypot(tile.position.x - camera.x, tile.position.z - camera.z) < (Within + 600) * scale);

			const start = performance.now();

			const {road: overRoad, foot: overFoot} = context.underpass ?? {road: null, foot: null};

			isBusy = true;
			context.work.add(function *(): Generator<void> {
				try {
					const {buildBridgeDecksInSteps, getBridgeMarks, getLanePaint, getMotorwayEdgesInSteps} = getMapmoor();
					const dressed: Set<BridgeSegment> = new Set();
					const marks = getBridgeMarks();
					const ownDecks = own.flatMap(landmark => {
						const decks = getOwnDecks(landmark, getGround, (lanesForward, lanesBackward, walk) => getLanePaint({
							lanesForward, lanesBackward, walkLeft: walk, walkRight: walk, material: MaterialNumbers.asphalt_road
						}), marks.foot | marks.beside);

						decks.filter(() => Dressed.has(landmark.name)).forEach(deck => dressed.add(deck));

						return decks;
					});
					const isOwn = new Set(ownDecks);
					const options = {tiles: pieces, getGround, scale, isLoaded, own: ownDecks};
					// what the game brings itself goes over the line already
					const clear = (decks: BridgeSegment[], under: Underpass, {slope}: BridgeRules): BridgeSegment[] => under ?
						[...clearDecks(decks.filter(deck => !isOwn.has(deck)), under, slope, scale, getBridgeMarks()), ...decks.filter(deck => isOwn.has(deck))] :
						decks;
					let segments = roadRules ?
						clear(yield* buildBridgeDecksInSteps({...options, rules: roadRules}), overRoad, roadRules) : [];

					let edges: MotorwayEdges = null;

					if (freeways.length) {
						edges = yield* getMotorwayEdgesInSteps({
							tiles: freeways.map(tile => ({x: tile.position.x, z: tile.position.z, pieces: tile.motorways})), getGround, decks: segments, scale
						});
						segments = edges.decks;
					}

					if (footRules) {
						segments.push(...clear(yield* buildBridgeDecksInSteps({...options, rules: footRules, foot: footRules}), overFoot, footRules));
					}

					// Heights come in for all the map around, and mostly nothing changes here
					const sum = `${cell} ${dressed.size} ` + segments.reduce(
						(all, s) => (all * 31 + s.ax + s.az + s.ay * 7 + s.by * 11 + s.groundA * 13 + s.groundB * 17) % 1e9, segments.length
					) + ` ${edges?.barriers.reduce((all, {points}) => points.reduce((sum, [x, y, z]) => (sum * 31 + x + y * 7 + z) % 1e9, all), 1) ?? ''}`;

					if (sum !== shape) {
						shape = sum;
						yield* build(segments, dressed, scale, camera, getStreets(streets), getGround, edges);
					}
				} finally {
					isBusy = false;
					// while more tiles come in, no more than half of the time goes into this
					wait = Math.min(15, Math.max(Every, (performance.now() - start) / 1000));
				}
			// after the tile one stands on, before those further away: their order is how far they are
			}, {key: group, order: Config.TileSize / 2});
		}
	};
}
