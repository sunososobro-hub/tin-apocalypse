import {finish} from "~/lib/steps";
import {
	DoorHeight, DoorWidth, isOnFloor, isStep, Obstacle, openBuildingInSteps, OpenedBuilding, Vertex
} from "~/app/world/interiors/openBuilding";
import {
	createDoor, createDoorState, Door, DoorHandle, DoorReach, DoorState, getHandle, getShutterPlace
} from "~/app/world/interiors/doors";
import {createShutterState, isRaised, ShutterBox, ShutterHalf, ShutterState} from "~/app/world/interiors/shutters";
import {furnishInSteps} from "~/app/world/interiors/furnish";
import {
	getPartHouseOutline, getPartHouseRoom, getPartHouseShell, getPartHouseWalls, getShutterWalls, getStandingFloor, planPartHouse
} from "~/app/world/interiors/partHouse";
import {forgetFloor, House, isInRing, isPlanned, Storey} from "~/app/world/interiors/housePlan";
import {furnishFlatsInSteps, furnishGroundInSteps, furnishUpstairsInSteps} from "~/app/world/interiors/houseRooms";
import {
	getHouseLines, getSlope, getStandingHeights, getStepLines, getWallLines, isInFootprint, isInHouse, isInSeenWall, isInSlab, isStoreyNear
} from "~/app/world/interiors/houseWalls";
import {findHouseWindow, isWithinTownhouse} from "~/app/world/interiors/windows";
import type {Window} from "../../lib/game/climb";
import {getPlaceId} from "~/app/world/people/Settlement";
import isMiddleIn, {isInTile} from "~/app/world/isMiddleIn";
import MathUtils from "~/lib/math/MathUtils";
import {isDeepWater, Place, stepByWater} from "~/lib/game/water";
import {readSeaCells} from "~/lib/scenery/sea";
import type {DeckIndex} from "../../../mapmoor/bridges";
import type {SightWall} from "./gardenWalls";
import CollisionGrid, {getChunkBoxes, Roof, toCell, Wall} from "./collisionGrid";
import getMapmoor from "~/lib/mapmoor";
import {isOnSite, type Site} from "~/app/world/landmarks/site";
import {
	ArcadeDepth, HouseDepth, HouseGroundFloor, HouseRecipes, HouseWidth, getHouseHeight
} from "~/lib/tile-processing/tile3d/taiwan/houseRecipes";

// What the walking person bumps into: the map's own buildings (their triangles), the made-up townhouses (boxes),
// utility poles, parked scooters, tree trunks and flower pots

/** A shot or a ray of light looks at the walls every so many meters */
const LineStep = 2;
/** Lower than this above the feet is stepped over, in meters */
const StepHeight = 0.4;
/** A roof has to be this much above the ground to count as being indoors */
const MinRoofHeight = 2;
const FloorReach = 1.5;
/** Stairs reach out of their tile by less than this, map units */
const StairMargin = 4;
/** Steps and floors up to this much above the feet are walked onto, in meters */
const StepUp = 0.8;
/** Map units one gets in one look; more is a jump to another place */
const DeckJump = 8;
/** Upstairs is furnished for whoever is this near to the front door, or inside */
const FurnishRadius = 10;
/** Somebody outside with the eyes this high over the ground floor climbs, and may get in by a window from this near. Map units */
const [ClimbRadius, ClimbHeight] = [3, 2.6];
/** The rooms of a floor are forgotten this much farther away than where they come. Map units */
const ForgetSlack = 1.5;
// Footprints of the street things that are in the way, in meters: half width, half length, height. From their models
const PoleBox = [0.2, 0.2, 9.5] as const;
const ScooterBox = [0.32, 0.86, 1.05] as const;
const FlowerPotBox = [0.36, 0.36, 0.72] as const;
/** Only the trunk is in the way: the crown is walked under */
const BetelPalmBox = [0.15, 0.15, 9.8] as const;
const BananaBox = [0.2, 0.2, 1.8] as const;
const TrunkBox = [0.2, 0.2, 4] as const;
const AcaciaBox = [0.25, 0.25, 3] as const;
/** The cones can be walked over */
const Boxes: Record<string, readonly [number, number, number]> = {
	utilityPole: PoleBox, plainPole: PoleBox, plainPoleTransformer: PoleBox, flowerPot: FlowerPotBox, betelPalm: BetelPalmBox, banana: BananaBox, acacia: AcaciaBox,
	streetLamp: [0.13, 0.13, 7], transformerBox: [0.87, 0.49, 1.45], mailboxPair: [0.62, 0.24, 1.38]
};
/** Farther than this from a building nothing stands in the way of its door, in meters */
const ObstacleReach = 4;
const SearchStep = 0.5;
const MaxSearchRadius = 80;
/** From one place to the next when looking for a way out of a landmark, in a small one and in those that reach farther. Walls in between count */
const [WayStep, LongWayStep, LongWay] = [1, 2, 30];
/** Buildings this near to the walking person get a door and a hollow ground floor */
const OpenRadius = 25;
/** How near the middle of a doorway is under its lintel */
const DoorwayDepth = 0.6;
/** This share of the body may be taken by a wall on the other side: slits from about 0.7 m for the player */
const SlitSlack = 0.125;
/** What is farther away throws no shadow that matters here, in meters */
const ShadeReach = 150;
/** Under an arcade or in a room the ceiling is about this far above the point, in meters */
const CeilingAbove = 1.8;
/** Under the box of a roll-up shutter */
const ShutterHeadroom = 2.3;
/** From the small door to the far end of its shutter and an arm's length on, with room to spare */
const HandleSearch = 8;
/** What stands on a tile has to be known once somebody is this near to it, in meters. Before that it may still be worked out */
const GridReach = 60;
/** So many corners of a tile are looked at in one step */
const CornersAtOnce = 6144;

/** The parts of a Tile that are needed here */
export interface CollisionTile {
	position: {x: number; z: number};
	extrudedMesh?: {positions: Float32Array; data?: Parameters<typeof openBuildingInSteps>[0]};
	interiors?: OpenedBuilding[];
	buildingOffsetMap?: Map<number, [number, number]>;
	/** Nobody lives there, as the map says */
	nonHomes?: Set<number>;
	isBuildingVisible?: (id: number) => boolean;
	addInterior?: (id: number, interior: OpenedBuilding) => void;
	/** What `addInterior` would have to work out */
	prepareInterior?: (interior: OpenedBuilding) => Generator<void>;
	/** With the ids of map buildings, or the keys of townhouses made of parts */
	removeInteriors?: (gone: Map<OpenedBuilding, number | string>) => void;
	changeInteriors?: (change: () => void) => void;
	/** What is left of buildings with a shop in them, and the shops (#243) */
	cutBuildings?: Map<number, Vertex[]>;
	shopTriangles?: Float32Array[];
	shopFloors?: {floor: number[][][]; floorHeight: number}[];
	instanceBuffers: Map<string, {rawLOD0: Float32Array}>;
	/** Where water is seen, see mapmoor's `getWaterMap` */
	water?: Uint8Array;
	sea?: Uint8Array;
	/** See `solidWalls.ts` */
	seaWalls?: Float32Array;
	/** `stands` of mapmoor's `createStairs` */
	stairs?: Float32Array;
}

interface MapBuilding {
	id: number;
	x: number;
	z: number;
	reach: number;
	/** Whether it has been tried */
	done: boolean;
}

/** One house that is being opened, a few steps in each frame */
interface Opening {
	tile: CollisionTile;
	steps: Generator<void>;
	/** Set if it is only a floor of a block of flats */
	storey?: Storey;
}

/** A floor of a high block that somebody is near to (`House.planFloor`) */
interface NearFloor {
	tile: CollisionTile;
	interior: OpenedBuilding;
	level: number;
	/** Where what stands in the way on it is */
	grid: CollisionGrid;
}

/** Something to do at this distance: the nearest is done first */
type Offer = (distance: number, tile: CollisionTile, start: () => Generator<void>, storey?: Storey) => void;

/** By its place, as others of the tile may go away */
const getHouseKey = (name: string, places: ArrayLike<number>, at: number): string => `${name}:${places[at]}:${places[at + 2]}`;

function getPartHouseKeys(tile: CollisionTile): Set<string> {
	const keys = new Set<string>();

	for (const [name, {rawLOD0}] of tile.instanceBuffers) {
		for (let i = 0; /^house\d+$/.test(name) && i < rawLOD0.length; i += 5) {
			keys.add(getHouseKey(name, rawLOD0, i));
		}
	}

	return keys;
}

interface Bounds {
	minX: number;
	minZ: number;
	maxX: number;
	maxZ: number;
}

const interiorBounds: WeakMap<OpenedBuilding, Bounds> = new WeakMap();

/** What an opened building takes of the ground, with its walls. Worked out once */
function getBounds(interior: OpenedBuilding): Bounds {
	let bounds = interiorBounds.get(interior);

	if (!bounds) {
		bounds = {minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity};

		const include = (x: number, z: number): void => {
			bounds.minX = Math.min(bounds.minX, x);
			bounds.minZ = Math.min(bounds.minZ, z);
			bounds.maxX = Math.max(bounds.maxX, x);
			bounds.maxZ = Math.max(bounds.maxZ, z);
		};

		interior.vertices.forEach(({position}) => include(position[0], position[2]));
		interior.floor.forEach(triangle => triangle.forEach(([x, z]) => include(x, z)));

		if (interior.house) {
			const [x0, x1, z0, z1] = interior.house.bounds;

			include(x0, z0);
			include(x1, z1);
		}

		interiorBounds.set(interior, bounds);
	}

	return bounds;
}

function isWithin({minX, minZ, maxX, maxZ}: Bounds, x: number, z: number): boolean {
	return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
}

/** What stands in the street of this tile: its middle and how far it reaches */
function getObstacles(tile: CollisionTile): Obstacle[] {
	const obstacles: Obstacle[] = [];

	for (const [name, {rawLOD0}] of tile.instanceBuffers) {
		const box = name === 'tree' ? TrunkBox : /^scooter\d+$/.test(name) ? ScooterBox : Boxes[name];
		const step = name === 'tree' ? 6 : 5;

		for (let i = 0; box && i < rawLOD0.length; i += step) {
			const scale = name === 'tree' ? 1 : rawLOD0[i + 3];

			obstacles.push({x: rawLOD0[i], z: rawLOD0[i + 2], radius: Math.hypot(box[0], box[1]) * scale});
		}
	}

	return obstacles;
}

/** The outlines of the townhouses made of parts, with their arcade */
function getPartHouseOutlines(tile: CollisionTile): number[][][] {
	const outlines: number[][][] = [];

	for (const [name, {rawLOD0}] of tile.instanceBuffers) {
		for (let i = 0; /^house\d+$/.test(name) && i < rawLOD0.length; i += 5) {
			outlines.push(getPartHouseOutline(rawLOD0[i], rawLOD0[i + 2], rawLOD0[i + 3], rawLOD0[i + 4]));
		}
	}

	return outlines;
}

function addHouse(
	grid: CollisionGrid, recipe: number, x: number, y: number, z: number, scale: number, rotation: number, hasUpstairs: boolean, key: string
): void {
	const fx = Math.sin(rotation);
	const fz = Math.cos(rotation);
	const top = y + getHouseHeight(HouseRecipes[recipe]) * scale;
	const half = HouseWidth / 2 * scale;
	const corner = (localX: number, localZ: number): [number, number] => (
		[x + fz * localX + fx * localZ, z - fx * localX + fz * localZ]
	);
	const back = -HouseDepth * scale;

	// Upstairs the front wall is in another place, see houseWalls.ts
	const wallTop = hasUpstairs ? y + (HouseGroundFloor - 0.1) * scale : top;

	for (const [ax, az, bx, bz] of getPartHouseWalls(x, z, scale, rotation, hasUpstairs)) {
		// Down to below the ground: a house on a slope stands on its highest corner
		grid.addWall({ax, az, bx, bz, bottom: -Infinity, top: wallTop, outside: key});
	}

	if (hasUpstairs) {
		// Over the shutter
		const [[ax, az], [bx, bz]] = [-ShutterHalf, ShutterHalf].map(at => corner(at * scale, -ArcadeDepth * scale));

		grid.addWall({ax, az, bx, bz, bottom: y + ShutterBox * scale, top: wallTop});
	}

	const [a, b, c, d] = [corner(-half, 0), corner(half, 0), corner(half, back), corner(-half, back)];

	for (const [p, q, r] of [[a, b, c], [a, c, d]]) {
		const roof: Roof = [p[0], top, p[1], q[0], top, q[1], r[0], top, r[1]];

		grid.addRoof(roof);
	}
}

/** Inside walls, stairs and rails, and the furniture upstairs. The floors of a high block come and go: `WalkCollision.keepFloors` */
function addRooms(grid: CollisionGrid, house: House): void {
	if (house.planFloor) {
		getWallLines(house, 0).forEach(line => grid.addWall(line));
		return;
	}

	getHouseLines(house).forEach(line => grid.addWall(line));
	house.storeys.forEach(storey => addFurniture(grid, storey));
}

const getFurnitureWalls = ({furniture = [], floorHeight}: Pick<OpenedBuilding, 'furniture' | 'floorHeight'>): Wall[] => (
	furniture.flatMap(({corners, height}) => corners.map(([ax, az], i) => {
		const [bx, bz] = corners[(i + 1) % corners.length];

		return {ax, az, bx, bz, bottom: floorHeight, top: floorHeight + height, isFurniture: true};
	}))
);

const addFurniture = (grid: CollisionGrid, storey: Pick<OpenedBuilding, 'furniture' | 'floorHeight'>): void => (
	getFurnitureWalls(storey).forEach(wall => grid.addWall(wall))
);

/**
 * Is somebody with the eyes at this height near to this floor: at the front door, inside, or climbing up the outside?
 * @param more a floor that is there goes only when one is this much farther away
 */
function isFloorNear({house, door}: OpenedBuilding, level: number, x: number, z: number, y: number, more: number = 0): boolean {
	const [x0, x1, z0, z1] = house.bounds;
	const out = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

	return isStoreyNear(house.storeys[level], y, more) && (
		out === 0 || Math.hypot(door.x - x, door.z - z) < FurnishRadius + 4 * more ||
		out < ClimbRadius + more && y > house.storeys[0].floorHeight + ClimbHeight - more
	);
}

/**
 * The wall below an open doorway, where the floor is higher than the street: a step, not a wall. The floor reaches as
 * far as the wall does, so whoever crosses it is lifted onto it (floorLift.ts)
 */
function isSill(corners: number[][], {door, floorHeight}: OpenedBuilding): boolean {
	return corners.every(([x, y, z]) => (
		y < floorHeight + 0.01 &&
		Math.abs((x - door.x) * door.inX + (z - door.z) * door.inZ) < 0.1 &&
		Math.abs((x - door.x) * door.inZ - (z - door.z) * door.inX) < DoorWidth / 2 + 0.01
	));
}

/** The hollow self of an opened building. Furniture is in the way like a wall is */
function addInterior(grid: CollisionGrid, interior: OpenedBuilding): void {
	for (let i = 0; i < interior.vertices.length; i += 3) {
		const corners = interior.vertices.slice(i, i + 3).map(v => v.position);

		if (!isStep(interior.vertices[i]) && !isSill(corners, interior)) {
			grid.addTriangle(corners.flat());
		}
	}

	addFurniture(grid, interior);

	if (interior.house) {
		addRooms(grid, interior.house);
	}
}

/** The same once somebody comes near: a house has some thousand triangles, and opens while one is still 25 m away (#711) */
function addInteriorLater(grid: CollisionGrid, interior: OpenedBuilding): void {
	const {minX, minZ, maxX, maxZ} = getBounds(interior);

	// furniture and doorsteps do not stick out farther than that
	grid.addLater(minX - 1, minZ - 1, maxX + 1, maxZ + 1, () => addInterior(grid, interior));
}

/** The leaf in its doorway, and where it stands when it is open */
function addDoor(grid: CollisionGrid, door: Door): void {
	const {state, shutter, hingeX: ax, hingeZ: az, alongX, alongZ, inX, inZ, floorHeight, scale} = door;

	// a shutter is all there is in its front (#1203): addShutter
	if (shutter) {
		return;
	}

	for (const [dx, dz, whenOpen] of [[alongX, alongZ, false], [inX, inZ, true]] as [number, number, boolean][]) {
		const [bx, bz] = [ax + dx, az + dz];

		// From the feet of somebody who still stands on the lower ground outside
		grid.addWall({
			ax, az, bx, bz, bottom: -Infinity, top: floorHeight + 2 * scale,
			isThere: () => state.isOpen === whenOpen
		});
	}
}

/** Whatever goes up with it has to be walked around until there is room below it */
function addShutter(grid: CollisionGrid, shutter: ShutterState, [x, y, z, scale, rotation]: number[]): void {
	for (const [ax, az, bx, bz] of getShutterWalls(x, z, scale, rotation)) {
		grid.addWall({
			ax, az, bx, bz, bottom: -Infinity, top: y + ShutterBox * scale, isThere: () => !isRaised(shutter)
		});
	}
}

/** A thing standing at the point: four walls around its footprint */
function addBox(grid: CollisionGrid, [halfWidth, halfLength, height]: readonly [number, number, number], buffer: Float32Array, at: number): void {
	// taken away with a scale of 0, and put back with what it had: the size is the one at the time of building
	const [x, y, z, scale, rotation] = buffer.subarray(at, at + 5);

	if (scale === 0) {
		return;
	}

	const fx = Math.sin(rotation) * scale;
	const fz = Math.cos(rotation) * scale;
	const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => (
		[x + fz * halfWidth * i + fx * halfLength * j, z - fx * halfWidth * i + fz * halfLength * j]
	));

	corners.forEach(([ax, az], i) => {
		const [bx, bz] = corners[(i + 1) % corners.length];

		grid.addWall({ax, az, bx, bz, bottom: -Infinity, top: y + height * scale, thing: {buffer, at}});
	});
}

/** All that may touch the circle, each once and in the order of the cells */
function getWallsAround(grid: CollisionGrid, x: number, z: number, radius: number): Iterable<Wall> {
	const [firstI, lastI, firstJ, lastJ] = [toCell(x - radius), toCell(x + radius), toCell(z - radius), toCell(z + radius)];

	if (firstI === lastI && firstJ === lastJ) {
		return grid.getWalls(firstI, firstJ) ?? [];
	}

	// a wall lies in every cell it passes
	const walls = new Set<Wall>();

	for (let i = firstI; i <= lastI; i++) {
		for (let j = firstJ; j <= lastJ; j++) {
			grid.getWalls(i, j)?.forEach(wall => walls.add(wall));
		}
	}

	return walls;
}

/** What the camera behind somebody may meet, see `lookAround` */
export interface Surroundings {
	/** Like `WalkCollision.getHeadroom` */
	getHeadroom: (x: number, z: number) => number | null;
	/** Whether `WalkCollision.push` would move somebody who stands there */
	isInWay: (x: number, z: number) => boolean;
	/** Those walls, in the coordinates of the map */
	getWalls: () => SightWall[];
}

/** The nearest place of the wall to the point, as a distance */
function getWallDistance({ax, az, bx, bz}: Wall, x: number, z: number): number {
	const dx = bx - ax;
	const dz = bz - az;
	const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));

	return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** Whether the box around the wall is farther from the point than this. Quick: nearly all walls are */
const isWallAway = ({ax, az, bx, bz}: Wall, x: number, z: number, radius: number): boolean => (
	(ax < bx ? ax : bx) > x + radius || (ax < bx ? bx : ax) < x - radius ||
	(az < bz ? az : bz) > z + radius || (az < bz ? bz : az) < z - radius
);

/** Shut, not taken away and not hidden */
const isWallThere = (grid: CollisionGrid, {isThere, thing, owner}: Wall): boolean => (
	!(thing && thing.buffer[thing.at + 3] === 0) && !(isThere && !isThere()) && !(owner !== undefined && grid.isHidden(owner))
);

/** Low enough to step over, or high enough to walk under */
const isPassed = ({bottom, top, from, to}: Wall, feet: number): boolean => (
	top < feet + StepHeight || bottom > feet + MinRoofHeight || feet < from || feet > to
);

/** Is this place of the wall inside the townhouse that one is in, and the wall that of another? */
const isNextDoor = ({outside, owner}: Wall, row: House | null, x: number, z: number): boolean => (
	row !== null && (owner !== undefined || outside !== undefined && outside !== row.key) && isInFootprint(row, x, z)
);

/** An opened ground floor with its front door */
export interface Room {
	floorHeight: number;
	/** The middle of the doorway and the way into the house */
	door: {x: number; z: number; inX: number; inZ: number};
	/** What moves in the doorway, in the coordinates of its tile */
	leaf: Door;
	houseId: number;
	/** Whether one can stand there: not on or under the stairs, unless they are asked for too */
	isFloor: (px: number, pz: number, withStairs?: boolean) => boolean;
}

export default class WalkCollision {
	/** Kept per tile, in tile coordinates. Built when the person first comes near */
	private readonly grids: WeakMap<CollisionTile, CollisionGrid> = new WeakMap();

	/** Per tile, the middle of every building and how far it reaches */
	private readonly buildings: WeakMap<CollisionTile, MapBuilding[]> = new WeakMap();

	/** Whose hollow self it is: the id of a map building, or the key of a townhouse */
	private readonly opened: WeakMap<CollisionTile, Map<OpenedBuilding, number | string>> = new WeakMap();

	private opening: Opening = null;
	private preparing: Opening = null;
	private readonly nearFloors: Map<Storey, NearFloor> = new Map();
	/** The rooms of one of them: before everything else, and that waits meanwhile */
	private planning: Opening = null;

	/** Townhouses made of parts that have their room already or are getting it, by `getHouseKey` */
	private readonly rooms: WeakMap<CollisionTile, Set<string>> = new WeakMap();

	/** The front doors of every tile, in tile coordinates */
	private readonly doors: WeakMap<CollisionTile, Door[]> = new WeakMap();

	/** What was done to a door outlives its tile. By the id of the house */
	private readonly doorStates: Map<number, DoorState> = new Map();
	private readonly shutterStates: Map<number, ShutterState> = new Map();

	/** The trunks of the dense woods (#250), which belong to no tile. Reach in meters around the point */
	public getTrunks: (x: number, z: number, reach: number) => {x: number; z: number; radius: number}[] = () => [];

	/** Things that stand by themselves and block the way (the landmarks, three/landmarks.ts), each as a tile of its own */
	public readonly solids: CollisionTile[] = [];

	/** The ground the landmarks take, known before their walls have come (#1459): nobody is put down there */
	public sites: Site[] = [];

	/** Floors of things that stand by themselves (the temple of the island, three/temple.ts): a height, or null off them */
	public readonly floors: (((x: number, z: number) => number | null) & {reach?: number})[] = [];
	/** The same for what lies below the ground, where that is open: the beds of ditches (#1156) */
	public readonly beds: ((x: number, z: number) => number | null)[] = [];
	/** And for those nobody climbs into, as their water is deep up to the walls: what drives in lies down there (mapmoor#171) */
	public readonly pits: ((x: number, z: number) => number | null)[] = [];

	/** Decks of the bridges (#686, three/bridges.ts): every height there is at a place */
	public readonly decks: ((x: number, z: number) => number[])[] = [];
	private getDecks: () => DeckIndex = null;
	private deckLift: number = 0;

	/**
	 * @param get those there are now: they change as tiles come and go
	 * @param lift map units: how much higher they are drawn, clear of the ground where the ramp begins
	 */
	public addDecks(get: () => DeckIndex, lift: number = 0): void {
		this.getDecks = get;
		this.deckLift = lift;
		this.decks.push((x, z) => get().getHeights(x, z).map(height => height + lift));
	}

	/** Height of the bridge that a road going this way is on here; null where there is none (yet), and for those that cross it */
	public getRoadDeck(x: number, z: number, heading: number): number | null {
		const height = this.getDecks?.().getAlong(x, z, heading) ?? null;

		return height === null ? null : height + this.deckLift;
	}

	/** They stand up there without having come up the ramp: a car that was driving over the bridge */
	public putOnDeck(one: object, x: number, z: number, height: number): void {
		this.onDecks.set(one, {x, z, height});
	}

	/**
	 * @param hasUpstairs houses get rooms, stairs and floors to climb to: only for an engine that draws them
	 * @param isGrowing tiles that are not there yet may still come. Without it `getTiles` has all there are
	 */
	public constructor(
		private readonly getTiles: () => Iterable<CollisionTile>, private readonly tileSize: number, private readonly hasUpstairs: boolean = false,
		private readonly isGrowing: boolean = false
	) {
	}

	private getDoorState(id: number, isUsable: boolean): DoorState {
		if (!this.doorStates.has(id)) {
			this.doorStates.set(id, createDoorState(id, isUsable));
		}

		return this.doorStates.get(id);
	}

	private getShutterState(id: number, recipe: number): ShutterState {
		if (!this.shutterStates.has(id)) {
			const {shutter, shutterColor} = HouseRecipes[recipe];

			this.shutterStates.set(id, createShutterState(shutter === 'shutter_half', shutterColor));
		}

		return this.shutterStates.get(id);
	}

	/** Townhouses made of parts have theirs from the start, buildings of the map once they are opened */
	public getDoors(tile: CollisionTile): Door[] {
		let doors = this.doors.get(tile);

		if (doors || !tile.extrudedMesh) {
			return doors ?? [];
		}

		doors = [];

		for (const [name, {rawLOD0}] of tile.instanceBuffers) {
			const recipe = name.match(/^house(\d+)$/)?.[1];

			for (let i = 0; recipe && i < rawLOD0.length; i += 5) {
				const [x, y, z, scale, rotation] = rawLOD0.subarray(i, i + 5);
				const id = getPlaceId(x + tile.position.x, z + tile.position.z);
				const state = this.getDoorState(id, true);
				const shutter = this.getShutterState(id, +recipe);

				doors.push({...createDoor('part', getPartHouseRoom(x, y, z, scale, rotation), scale, state, true, shutter), houseId: id});
			}
		}

		this.doors.set(tile, doors);

		return doors;
	}

	/** The door whose handle can be reached from here, or null */
	public findDoor(x: number, z: number): Door | null {
		let nearest: Door = null;
		let least = Infinity;

		for (const tile of this.getTiles()) {
			for (const door of this.getDoors(tile)) {
				const distance = Math.hypot(door.x + tile.position.x - x, door.z + tile.position.z - z) / door.scale;

				if (door.isUsable && distance < DoorReach && distance < least) {
					nearest = door;
					least = distance;
				}
			}
		}

		return nearest;
	}

	/**
	 * The door or shutter that can be reached from here, or null
	 * @param feet how high one stands: not from the floor above
	 */
	public findHandle(x: number, z: number, feet: number | null = null): DoorHandle | null {
		let nearest: DoorHandle = null;

		for (const tile of this.getTiles()) {
			for (const door of this.getDoors(tile)) {
				const [px, pz] = [x - tile.position.x, z - tile.position.z];

				// Nearly all of them are far away
				if (!door.isUsable || Math.abs(door.x - px) + Math.abs(door.z - pz) > HandleSearch ||
					feet !== null && feet > door.floorHeight + MinRoofHeight) {
					continue;
				}

				const handle = getHandle(door, px, pz);

				if (handle.distance < (nearest?.distance ?? DoorReach)) {
					nearest = {...handle, x: door.x + tile.position.x, z: door.z + tile.position.z};
				}
			}
		}

		return nearest;
	}

	/** How far the point is from the square of the tile */
	private getDistanceTo({position}: CollisionTile, x: number, z: number): number {
		return Math.hypot(
			Math.max(0, position.x - x, x - position.x - this.tileSize), Math.max(0, position.z - z, z - position.z - this.tileSize)
		);
	}

	/**
	 * Works out what stands on the tiles that somebody comes near to, before anybody bumps into it. In one go it took a
	 * phone 40 ms, each time that the map grew (#711)
	 * @param ms to work at it in this call
	 */
	public prepareNear(x: number, z: number, ms: number): void {
		const until = performance.now() + ms;

		do {
			if (!this.preparing) {
				const [tile] = Array.from(this.getTiles())
					.filter(o => o.addInterior && o.extrudedMesh && !this.grids.has(o) && this.getDistanceTo(o, x, z) <= this.tileSize / 2)
					.sort((a, b) => this.getDistanceTo(a, x, z) - this.getDistanceTo(b, x, z));

				if (!tile) {
					return;
				}

				this.preparing = {tile, steps: this.prepareGrid(tile)};
			}

			if (this.preparing.steps.next().done) {
				this.preparing = null;
			}
		} while (performance.now() < until);
	}

	private *prepareGrid(tile: CollisionTile): Generator<void> {
		const {positions} = tile.extrudedMesh;
		let left = CornersAtOnce;

		for (const [start, size] of tile.buildingOffsetMap?.values() ?? []) {
			getChunkBoxes(positions, start, start + size);
			left -= size;

			if (left < 0) {
				left = CornersAtOnce;
				yield;
			}
		}

		yield;
		this.getGrid(tile);
	}

	private getGrid(tile: CollisionTile): CollisionGrid {
		let grid = this.grids.get(tile);

		// A tile that is still loading has nothing to remember yet
		if (grid || !tile.extrudedMesh) {
			return grid;
		}

		// An opened building is walked into as its hollow self, and one that another tile draws is met there
		grid = new CollisionGrid(id => !tile.isBuildingVisible(id));

		const {positions} = tile.extrudedMesh;
		let done = 0;

		for (const [id, [start, size]] of tile.buildingOffsetMap ?? []) {
			grid.addTrianglesLater(positions, start, start + size, tile.isBuildingVisible && id);
			done = Math.max(done, start + size);
		}

		grid.addTrianglesLater(positions, done, positions.length / 3);

		for (const interior of tile.interiors ?? []) {
			addInteriorLater(grid, interior);
		}

		for (const vertices of tile.cutBuildings?.values() ?? []) {
			const corners = new Float32Array(vertices.length * 3);

			vertices.forEach(({position}, i) => corners.set(position, i * 3));
			grid.addTrianglesLater(corners, 0, vertices.length);
		}

		for (const triangles of tile.shopTriangles ?? []) {
			grid.addTrianglesLater(triangles, 0, triangles.length / 3);
		}

		// walls against the sea, higher than anybody (mapmoor#119)
		for (let i = 0; i < (tile.seaWalls?.length ?? 0); i += 6) {
			const [ax, az, bx, bz, bottom, top] = tile.seaWalls.subarray(i, i + 6);

			grid.addWall({ax, az, bx, bz, bottom, top});
		}

		this.addInstancesLater(grid, tile);

		for (const door of this.getDoors(tile)) {
			addDoor(grid, door);
		}

		this.grids.set(tile, grid);

		return grid;
	}

	/** The townhouses made of parts, and what stands in the street */
	private addInstancesLater(grid: CollisionGrid, tile: CollisionTile): void {
		for (const [name, {rawLOD0}] of tile.instanceBuffers) {
			const recipe = name.match(/^house(\d+)$/)?.[1];
			const isTree = name === 'tree';
			const box = isTree ? TrunkBox : /^scooter\d+$/.test(name) ? ScooterBox : Boxes[name];

			if (!recipe && !box) {
				continue;
			}

			// Trees have their picture's number after the rotation, and their scale is their height, not a factor of the model
			for (let i = 0; i < rawLOD0.length; i += isTree ? 6 : 5) {
				const [x, y, z, size, rotation] = rawLOD0.subarray(i, i + 5);
				const scale = isTree ? 1 : size;
				const reach = (recipe ? HouseDepth + HouseWidth : Math.hypot(box[0], box[1])) * scale;

				grid.addLater(x - reach, z - reach, x + reach, z + reach, () => {
					if (recipe) {
						addHouse(grid, +recipe, x, y, z, scale, rotation, this.hasUpstairs, getHouseKey(name, [x, y, z], 0));
						addShutter(grid, this.getShutterState(getPlaceId(x + tile.position.x, z + tile.position.z), +recipe), [x, y, z, scale, rotation]);
					} else if (isTree) {
						addBox(grid, box, new Float32Array([x, y, z, 1, rotation]), 0);
					} else {
						addBox(grid, box, rawLOD0, i);
					}
				});
			}
		}
	}

	/** Calls back with every loaded tile around the point, and the point in its coordinates */
	private forEachNear(x: number, z: number, margin: number, callback: (grid: CollisionGrid, localX: number, localZ: number, tile: CollisionTile) => void): void {
		for (const tile of [...Array.from(this.getTiles()), ...this.solids]) {
			const localX = x - tile.position.x;
			const localZ = z - tile.position.z;

			// Big buildings stick out of their tile
			if (localX < -margin || localZ < -margin || localX > this.tileSize + margin || localZ > this.tileSize + margin) {
				continue;
			}

			// nothing of it is in the way here yet, and it is being worked out (`prepareNear`)
			if (tile.addInterior && !this.grids.has(tile) && this.getDistanceTo(tile, x, z) > GridReach) {
				continue;
			}

			const grid = this.getGrid(tile);

			if (grid) {
				callback(grid, localX, localZ, tile);
			}
		}
	}

	/** Whether the buildings at the point are there yet */
	public isLoaded(x: number, z: number): boolean {
		for (const tile of this.getTiles()) {
			const localX = x - tile.position.x;
			const localZ = z - tile.position.z;

			if (localX >= 0 && localZ >= 0 && localX < this.tileSize && localZ < this.tileSize) {
				return !!tile.extrudedMesh;
			}
		}

		return false;
	}

	/**
	 * Changes the buildings of a tile. The houses that were open stay open, so that whoever is in one of them stays in,
	 * apart from those that are gone or cut now. Opening all of them again took a phone half a second (#711)
	 */
	public rebuild(tile: CollisionTile, change: () => void): void {
		const opened = this.opened.get(tile) ?? new Map<OpenedBuilding, number | string>();
		const mapDoors = (this.doors.get(tile) ?? []).filter(({kind}) => kind === 'map');

		if (this.opening?.tile === tile) {
			this.opening = null;
		}

		const changeAll = (): void => {
			change();

			const houses = getPartHouseKeys(tile);
			const gone = Array.from(opened).filter(([, id]) => typeof id === 'string' ? !houses.has(id) : tile.cutBuildings?.has(id));

			gone.forEach(([interior]) => opened.delete(interior));
			tile.removeInteriors?.(new Map(gone));
		};

		if (tile.changeInteriors) {
			tile.changeInteriors(changeAll);
		} else {
			changeAll();
		}

		const isOpen = new Set(opened.values());

		this.grids.delete(tile);
		this.rooms.set(tile, new Set(Array.from(isOpen).filter((id): id is string => typeof id === 'string')));
		this.doors.delete(tile);

		if (mapDoors.length > 0) {
			const left = new Set(Array.from(opened.keys(), ({door}) => `${door.x}:${door.z}`));

			this.getDoors(tile).push(...mapDoors.filter(({x, z}) => left.has(`${x}:${z}`)));
		}

		// what could not be opened before may have room for a door now
		for (const building of this.buildings.get(tile) ?? []) {
			building.done = isOpen.has(building.id);
		}
	}

	/**
	 * Gives the buildings around the point their door and ground floor, the nearest first
	 * @param ms to work at it in this call: a house takes a phone 100 ms and more (#711)
	 * @param feet how high one stands: of a block of flats only the floors near to that are furnished. Without it all are
	 * @returns whether all of them are open
	 */
	public openNear(
		x: number, z: number, getGround: (x: number, z: number) => number | null, ms: number = Infinity, feet: number | null = null
	): boolean {
		const until = performance.now() + ms;

		if (feet !== null) {
			this.keepFloors(x, z, feet);
		}

		do {
			if (this.planning) {
				if (this.planning.steps.next().done) {
					this.planning = this.planNext(feet);
				}

				continue;
			}

			this.opening ??= this.findNext(x, z, getGround, feet);

			if (!this.opening) {
				return true;
			}

			if (this.opening.steps.next().done) {
				this.opening = null;
			}
		} while (performance.now() < until);

		return false;
	}

	/** What has to be done next around the point. Null when there is nothing */
	private findNext(
		x: number, z: number, getGround: (x: number, z: number) => number | null, feet: number | null
	): Opening | null {
		let next: Opening = null;
		let least = Infinity;
		const offer: Offer = (distance, tile, start, storey): void => {
			if (distance < least) {
				least = distance;
				next = {tile, steps: start(), storey};
			}
		};

		this.forEachNear(x, z, this.tileSize / 2, (grid, localX, localZ, tile) => {
			this.offerPartHouses(tile, localX, localZ, offer);
			this.offerUpstairs(tile, localX, localZ, feet, offer);

			if (!tile.addInterior) {
				return;
			}

			if (!this.buildings.has(tile)) {
				offer(0, tile, () => this.listBuildings(tile));
				return;
			}

			for (const building of this.buildings.get(tile)) {
				const distance = Math.max(0, Math.hypot(building.x - localX, building.z - localZ) - building.reach);

				// A building drawn by the next tile is hidden in this one, and is opened there
				if (!building.done && distance <= OpenRadius && tile.isBuildingVisible(building.id) && this.isOpenedIn(tile, building)) {
					offer(distance, tile, () => this.openMapBuilding(tile, building, getGround));
				}
			}
		});

		return next;
	}

	/**
	 * Two tiles may have the same building, each with other walls, other neighbors and in other numbers: rooms come out
	 * different. So it is always opened as the tile with its middle has it, and waits for that one (#1447)
	 */
	private isOpenedIn(tile: CollisionTile, {id, x, z}: MapBuilding): boolean {
		if (isInTile(x, z, this.tileSize)) {
			return true;
		}

		for (const other of this.getTiles()) {
			if (isInTile(x + tile.position.x - other.position.x, z + tile.position.z - other.position.z, this.tileSize)) {
				// the map may have a row of houses there instead, or call another one by this number
				return !!other.extrudedMesh && !(other.buildingOffsetMap?.has(id) && isMiddleIn(other, id));
			}
		}

		return !this.isGrowing;
	}

	private *listBuildings(tile: CollisionTile): Generator<void> {
		const {positions} = tile.extrudedMesh;
		const list: MapBuilding[] = [];
		let left = CornersAtOnce;

		for (const [id, [start, size]] of tile.buildingOffsetMap) {
			let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;

			for (let i = start * 3; i < (start + size) * 3; i += 3) {
				minX = Math.min(minX, positions[i]);
				maxX = Math.max(maxX, positions[i]);
				minZ = Math.min(minZ, positions[i + 2]);
				maxZ = Math.max(maxZ, positions[i + 2]);
			}

			list.push({id, x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, reach: Math.hypot(maxX - minX, maxZ - minZ) / 2, done: false});
			left -= size;

			if (left < 0) {
				left = CornersAtOnce;
				yield;
			}
		}

		this.buildings.set(tile, list);
	}

	private noteOpened(tile: CollisionTile, interior: OpenedBuilding, id: number | string): void {
		if (!this.opened.has(tile)) {
			this.opened.set(tile, new Map());
		}

		this.opened.get(tile).set(interior, id);
	}

	private *openMapBuilding(
		tile: CollisionTile, building: MapBuilding, getGround: (x: number, z: number) => number | null
	): Generator<void> {
		building.done = true;

		const [start, size] = tile.buildingOffsetMap.get(building.id);
		const worldGround = (px: number, pz: number): number | null => getGround(px + tile.position.x, pz + tile.position.z);
		const isNear = (px: number, pz: number, reach: number): boolean =>
			Math.hypot(px - building.x, pz - building.z) < building.reach + reach;
		const interior = yield* openBuildingInSteps(
			tile.extrudedMesh.data, start, size, worldGround,
			getObstacles(tile).filter(o => isNear(o.x, o.z, ObstacleReach)),
			getPartHouseOutlines(tile).filter(([[px, pz]]) => isNear(px, pz, HouseDepth * 2)),
			building.id, this.hasUpstairs,
			MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(building.x + tile.position.x, building.z + tile.position.z).lat),
			tile.nonHomes?.has(building.id)
		);

		if (!interior) {
			return;
		}

		const at = MathUtils.meters2degrees(interior.door.x + tile.position.x, interior.door.z + tile.position.z);

		// The building decides the furniture, so it stays the same
		interior.furniture = yield* (interior.house ?
			furnishGroundInSteps(interior.house, building.id % 2147483646, interior.door) :
			furnishInSteps(interior, building.id % 2147483646, MathUtils.getMercatorScaleFactor(at.lat)));

		yield;

		if (tile.prepareInterior && tile.extrudedMesh) {
			yield* tile.prepareInterior(interior);
		}

		// all of the rest is one step: nobody stands between the solid house and the hollow one
		yield;

		if (!tile.extrudedMesh || !tile.isBuildingVisible(building.id)) {
			// left to another tile meanwhile
			building.done = false;
			return;
		}

		// The doorway of a map building is measured in map units
		const door = {...createDoor('map', interior, 1, this.getDoorState(building.id, true), true), houseId: building.id};
		const grid = this.getGrid(tile);

		this.getDoors(tile).push(door);
		tile.addInterior(building.id, interior);
		this.noteOpened(tile, interior, building.id);
		// The solid walls are passed over from now on: nothing else of the tile has to be sorted again
		addInteriorLater(grid, interior);
		addDoor(grid, door);
	}

	/** Furniture for the upper floors of a house that somebody is about to enter */
	private offerUpstairs(tile: CollisionTile, localX: number, localZ: number, feet: number | null, offer: Offer): void {
		for (const interior of tile.interiors ?? []) {
			const {house, door, floor} = interior;

			if (house?.storeys[0].flats) {
				this.offerFlats(tile, interior, localX, localZ, feet, offer);
				continue;
			}

			if (!house || !house.storeys.some((storey, i) => i > 0 && !storey.furniture)) {
				continue;
			}

			const distance = Math.hypot(door.x - localX, door.z - localZ);

			if (distance < FurnishRadius || isOnFloor(localX, localZ, floor)) {
				offer(Math.min(distance, FurnishRadius), tile, () => this.furnishAbove(tile, interior));
			}
		}
	}

	/** A floor of a block at a time. The ground floor comes last of all that is near: people hide there too, but nobody sees it from the street */
	private offerFlats(
		tile: CollisionTile, interior: OpenedBuilding, localX: number, localZ: number, feet: number | null, offer: Offer
	): void {
		const {house, door} = interior;
		// the floors above may reach farther than the ground floor: over an arcade
		const distance = isInFootprint(house, localX, localZ) ? 0 : Math.hypot(door.x - localX, door.z - localZ);

		for (const [level, storey] of house.storeys.entries()) {
			const isHere = level === 0 || (house.planFloor ?
				isPlanned(storey) && this.nearFloors.has(storey) :
				distance < FurnishRadius && (feet === null || isStoreyNear(storey, feet)));

			if (storey.furniture || !isHere) {
				continue;
			}

			// the floor one is on goes before those over and under it
			const aside = feet === null ? 0 : Math.abs(storey.floorHeight - feet) / 100;

			offer(
				(distance < FurnishRadius || level > 0 ? Math.min(distance, FurnishRadius) : OpenRadius + distance) + aside, tile,
				() => this.furnishFlats(tile, interior, level), storey
			);
		}
	}

	/**
	 * Of the high blocks (`House.planFloor`) only the floors near to somebody have rooms, walls and furniture, so that a
	 * tower takes no more than a low house (#1189). What one stands on is there always (`getStandingHeights`): nobody on
	 * another floor falls, whether there are rooms around them or not
	 * @param y of the eyes
	 */
	private keepFloors(x: number, z: number, y: number): void {
		const tiles = new Set(this.getTiles());

		for (const [storey, {tile, interior, level, grid}] of this.nearFloors) {
			if (!tiles.has(tile) || !tile.interiors.includes(interior) ||
				!isFloorNear(interior, level, x - tile.position.x, z - tile.position.z, y, ForgetSlack)) {
				this.opening = this.opening?.storey === storey ? null : this.opening;
				this.planning = this.planning?.storey === storey ? null : this.planning;

				grid.removeWalls(storey);
				forgetFloor(storey);
				this.nearFloors.delete(storey);
			}
		}

		for (const tile of tiles) {
			const [localX, localZ] = [x - tile.position.x, z - tile.position.z];

			for (const interior of (tile.interiors ?? []).filter(({house}) => house?.planFloor)) {
				const {house} = interior;

				for (let level = 1; level < house.storeys.length; level++) {
					const storey = house.storeys[level];
					const known = this.nearFloors.get(storey);

					if (known ? known.grid !== this.grids.get(tile) : isFloorNear(interior, level, localX, localZ, y)) {
						this.addFloor(tile, interior, level);
					}
				}

				// in time as a rule, among the work of the frames. Otherwise now: there is no walking through walls that are still to come
				const level = isInFootprint(house, localX, localZ) ?
					house.storeys.findIndex(({floorHeight}, i) => y > floorHeight && !(y > house.storeys[i + 1]?.floorHeight)) :
					0;

				if (level > 0 && !isPlanned(house.storeys[level]) && this.nearFloors.has(house.storeys[level])) {
					finish(this.planning?.storey === house.storeys[level] ? this.planning.steps : this.planFloor(house, level));
					this.planning = null;
				}
			}
		}

		this.planning ??= this.planNext(y);
	}

	/** The nearest floor that has no rooms yet */
	private planNext(y: number): Opening | null {
		const [next] = Array.from(this.nearFloors).filter(([storey]) => !isPlanned(storey))
			.sort(([a], [b]) => Math.abs(a.floorHeight - y) - Math.abs(b.floorHeight - y));

		return next ? {tile: next[1].tile, steps: this.planFloor(next[1].interior.house, next[1].level), storey: next[0]} : null;
	}

	/** What is known of a floor already is in the way from now on */
	private addFloor(tile: CollisionTile, interior: OpenedBuilding, level: number): void {
		const {house} = interior;
		const storey = house.storeys[level];
		const grid = this.getGrid(tile);

		if (grid) {
			this.nearFloors.set(storey, {tile, interior, level, grid});
			grid.addWalls(storey, [...getStepLines(house, level), ...getWallLines(house, level), ...getFurnitureWalls(storey)]);
		}
	}

	private *planFloor(house: House, level: number): Generator<void> {
		const storey = house.storeys[level];

		yield* house.planFloor(level);
		this.nearFloors.get(storey)?.grid.addWalls(storey, getWallLines(house, level));
	}

	private *furnishFlats(tile: CollisionTile, interior: OpenedBuilding, level: number): Generator<void> {
		const {house, door} = interior;
		const storey = house.storeys[level];
		const seed = Math.abs(getPlaceId(door.x + tile.position.x, door.z + tile.position.z));

		if (house.planFloor && level > 0) {
			storey.furniture = yield* furnishFlatsInSteps(house, level, seed, door);
			this.nearFloors.get(storey)?.grid.addWalls(storey, getFurnitureWalls(storey));
			return;
		}

		const furniture = yield* furnishFlatsInSteps(house, level, seed, door);
		const grid = this.getGrid(tile);

		// what stands on the ground floor is kept with the building, not with the storey
		storey.furniture = level ? furniture : [];

		if (!level) {
			interior.furniture = [...interior.furniture ?? [], ...furniture];
		}

		if (grid) {
			addFurniture(grid, {furniture, floorHeight: storey.floorHeight});
		}
	}

	private *furnishAbove(tile: CollisionTile, {house, door}: OpenedBuilding): Generator<void> {
		yield* furnishUpstairsInSteps(house, Math.abs(getPlaceId(door.x + tile.position.x, door.z + tile.position.z)), door);

		const grid = this.getGrid(tile);

		house.storeys.forEach((storey, i) => i > 0 && grid && addFurniture(grid, storey));
	}

	/** The townhouses made of parts are hollow already: near ones get their floor to stand on and their furniture */
	private offerPartHouses(tile: CollisionTile, localX: number, localZ: number, offer: Offer): void {
		if (!tile.interiors) {
			return;
		}

		for (const [name, {rawLOD0}] of tile.instanceBuffers) {
			if (!/^house\d+$/.test(name)) {
				continue;
			}

			for (let i = 0; i < rawLOD0.length; i += 5) {
				const distance = Math.hypot(rawLOD0[i] - localX, rawLOD0[i + 2] - localZ);

				if (distance <= (OpenRadius + HouseDepth) * rawLOD0[i + 3] && !this.rooms.get(tile)?.has(getHouseKey(name, rawLOD0, i))) {
					const place = Array.from(rawLOD0.subarray(i, i + 5));

					offer(distance, tile, () => this.openPartHouse(tile, name, place));
				}
			}
		}
	}

	private *openPartHouse(tile: CollisionTile, name: string, place: number[]): Generator<void> {
		const [x, y, z, scale, rotation] = place;
		const key = getHouseKey(name, place, 0);
		const seed = getPlaceId(x + tile.position.x, z + tile.position.z);
		const room = getPartHouseRoom(x, y, z, scale, rotation);

		if (!this.rooms.has(tile)) {
			this.rooms.set(tile, new Set());
		}

		this.rooms.get(tile).add(key);

		if (this.hasUpstairs) {
			room.house = yield* planPartHouse(HouseRecipes[+name.slice('house'.length)], x, y, z, scale, rotation, seed);
			room.furniture = yield* furnishGroundInSteps(room.house, seed, room.door, room.avoided);
			room.house.key = key;
		} else {
			room.furniture = yield* furnishInSteps(room, seed, scale);
			room.shell = getPartHouseShell(x, y, z, scale, rotation, seed);
		}

		yield;

		const grid = this.getGrid(tile);

		if (!grid) {
			return;
		}

		// before anybody asks for its bounds: they are only worked out once
		room.floor = getStandingFloor(x, z, scale, rotation);
		addInteriorLater(grid, room);
		tile.interiors.push(room);
		this.noteOpened(tile, room, key);
	}

	/** The floor or the steps of an opened building or the pavement of a shop under the feet, or null outside */
	public getFloorHeight(x: number, z: number, feet: number): number | null {
		const heights: number[] = [];

		for (const tile of this.getTiles()) {
			const localX = x - tile.position.x;
			const localZ = z - tile.position.z;

			for (const interior of tile.interiors ?? []) {
				// asked for everybody in the street in every frame, and most houses are elsewhere (#711)
				if (!isWithin(getBounds(interior), localX, localZ)) {
					continue;
				}

				if (Math.abs(interior.floorHeight - feet) < (interior.floorReach ?? FloorReach) && isOnFloor(localX, localZ, interior.floor)) {
					heights.push(interior.floorHeight);
				}

				if (interior.house) {
					heights.push(...getStandingHeights(interior.house, localX, localZ, feet, FloorReach));
				}
			}

			for (const {floor, floorHeight} of tile.shopFloors ?? []) {
				if (Math.abs(floorHeight - feet) < FloorReach && isOnFloor(localX, localZ, floor)) {
					heights.push(floorHeight);
				}
			}
		}

		for (const deck of this.decks) {
			heights.push(...deck(x, z).filter(h => Math.abs(h - feet) < FloorReach));
		}

		const stair = this.getStairHeight(x, z);

		// There is nothing below them to walk in
		if (stair !== null && feet - stair < FloorReach) {
			heights.push(stair);
		}

		for (const floor of [...this.floors, ...this.beds]) {
			const height = floor(x, z);

			if (height !== null && Math.abs(height - feet) < ((floor as WalkCollision['floors'][0]).reach ?? FloorReach)) {
				heights.push(height);
			}
		}

		if (!heights.length) {
			return null;
		}

		const reached = heights.filter(h => h < feet + StepUp);

		return reached.length ? Math.max(...reached) : Math.min(...heights);
	}

	/** Whether this floor from `getFloorHeight` is the bed of a ditch and no floor over it */
	public isBed(x: number, z: number, floor: number | null): boolean {
		return floor !== null && this.beds.some(bed => bed(x, z) === floor);
	}

	private readonly stairFinders: WeakMap<Float32Array, (x: number, z: number) => number | null> = new WeakMap();

	/** The step of the outdoor stairs there (mapmoor#174), or null */
	private getStairHeight(x: number, z: number): number | null {
		let found: number = null;

		for (const {stairs, position} of this.getTiles()) {
			const [localX, localZ] = [x - position.x, z - position.z];

			if (!stairs || Math.min(localX, localZ) < -StairMargin || Math.max(localX, localZ) > this.tileSize + StairMargin) {
				continue;
			}

			if (!this.stairFinders.has(stairs)) {
				this.stairFinders.set(stairs, getMapmoor().createStairFinder(stairs));
			}

			const height = this.stairFinders.get(stairs)(localX, localZ);

			found = height === null || found > height ? found : height;
		}

		return found;
	}

	/** What is built over the land, as `getBridgeHeight` and the steps of outdoor stairs: under those nobody walks, from their sides one comes up */
	public getDeckHeight(x: number, z: number, feet: number): number | null {
		const [deck, stair] = [this.getBridgeHeight(x, z, feet), this.getStairHeight(x, z)];

		return stair === null || feet - stair >= FloorReach || deck !== null && deck > stair ? deck : stair;
	}

	/** The deck of a bridge that somebody or something with its feet (or wheels) at this height stands on, or null (#686) */
	public getBridgeHeight(x: number, z: number, feet: number): number | null {
		let found: number = null;

		for (const deck of this.decks) {
			for (const height of deck(x, z)) {
				if (height < feet + StepUp && feet - height < FloorReach && (found === null || height > found)) {
					found = height;
				}
			}
		}

		return found;
	}

	/**
	 * The height under a wheel of a vehicle whose middle stands at `under`: the deck there; over the side of a bridge as high
	 * as the middle, so that the vehicle does not tip towards the street below; else the bed of a deep channel, or `land`
	 */
	public getWheelHeight<T extends number | null>(x: number, z: number, under: number, land: T): number | T {
		const ground = this.getPitHeight(x, z) ?? land;

		if (!this.decks.length) {
			return this.getStairHeight(x, z) ?? ground;
		}

		return this.getDeckHeight(x, z, under) ?? (ground !== null && under - ground > FloorReach ? under : ground);
	}

	/** The bed of a deep channel that is open there, else null */
	public getPitHeight(x: number, z: number): number | null {
		for (const pit of this.pits) {
			const height = pit(x, z);

			if (height !== null) {
				return height;
			}
		}

		return null;
	}

	/** Where each one was last asked about on a deck, and how high: from there the next look goes on */
	private readonly onDecks: WeakMap<object, {x: number; z: number; height: number}> = new WeakMap();

	/**
	 * The height under `one` here: a deck that is reached from where they were, else the ground. So a car or a walker that
	 * came up the ramp stays up, and one under the bridge stays below. Into a deep channel a car falls. `one` is any object that is the same from frame to frame
	 */
	public followDeck(one: object, x: number, z: number, land: number): number {
		const ground = this.getPitHeight(x, z) ?? land;

		const last = this.onDecks.get(one);
		// somewhere else at once (got in elsewhere, put on another road): they start on the ground there
		const isNear = !!last && Math.abs(x - last.x) + Math.abs(z - last.z) < DeckJump;
		const deck = this.getDeckHeight(x, z, isNear ? last.height : ground);

		if (deck !== null) {
			this.onDecks.set(one, {x, z, height: deck});

			return Math.max(deck, ground);
		}

		// kept while the decks are away for a moment, or where nothing is over it
		return ground;
	}

	/** A window to get in or out through from here (#770), in map coordinates */
	public findWindow(x: number, z: number, feet: number): Window | null {
		let best: {window: Window; far: number} = null;
		let origin: {x: number; z: number} = null;

		for (const tile of this.getTiles()) {
			const [localX, localZ] = [x - tile.position.x, z - tile.position.z];

			const townhouses = (tile.interiors ?? []).map(({house}) => house).filter(house => house?.frame);

			for (const {house} of tile.interiors ?? []) {
				// within 8 m of the house
				if (!house || localX < house.bounds[0] - 8 * house.unit || localX > house.bounds[1] + 8 * house.unit ||
					localZ < house.bounds[2] - 8 * house.unit || localZ > house.bounds[3] + 8 * house.unit) {
					continue;
				}

				const found = findHouseWindow(house, localX, localZ, feet);

				const isUnseen = found && !house.frame &&
					townhouses.some(other => isWithinTownhouse(other, found.window.hole.x, found.window.hole.z));

				if (found && !isUnseen && (!best || found.far < best.far)) {
					[best, origin] = [found, tile.position];
				}
			}
		}

		if (!best) {
			return null;
		}

		const {id, hole, to, isWayOut} = best.window;
		const move = (spot: typeof hole): typeof hole => ({x: spot.x + origin.x, z: spot.z + origin.z, feet: spot.feet});

		return {id: `${Math.round(origin.x)}:${Math.round(origin.z)}:${id}`, hole: move(hole), to: move(to), isWayOut};
	}

	/** The house with rooms that the point is in, at this height, with its tile */
	private findHouse(x: number, z: number, y: number): {house: House; tile: CollisionTile} | null {
		for (const tile of this.getTiles()) {
			for (const {house} of tile.interiors ?? []) {
				if (house && isInHouse(house, x - tile.position.x, z - tile.position.z, y)) {
					return {house, tile};
				}
			}
		}

		return null;
	}

	/** On a floor above the ground floor, or nearly there. The dead do not climb stairs yet */
	public isUpstairs(x: number, z: number, feet: number): boolean {
		const found = this.findHouse(x, z, feet + StepUp);

		return found?.house.storeys.length > 1 && feet > found.house.storeys[1].floorHeight - StepUp;
	}

	/** Is somebody on the ground under the same roof, with a floor in between? */
	public isFloorBetween(x: number, z: number, feet: number, targetX: number, targetZ: number): boolean {
		const found = this.findHouse(x, z, feet + StepUp);

		return found !== null && this.isUpstairs(x, z, feet) &&
			isInFootprint(found.house, targetX - found.tile.position.x, targetZ - found.tile.position.z);
	}

	/** How steeply the steps under the feet go up the way one looks: 0 on a level floor, and on the way down */
	public getClimb(x: number, z: number, feet: number, yaw: number): number {
		const found = this.findHouse(x, z, feet + StepUp);

		return found ? Math.max(0, getSlope(found.house, x - found.tile.position.x, z - found.tile.position.z, feet, yaw)) : 0;
	}

	/**
	 * For the camera behind somebody who stands in a house with rooms: tells whether a point is in a wall, a floor, a
	 * ceiling, the steps or something that stands there. Null for a person who is not in such a house
	 */
	public getIndoorView(x: number, z: number, eye: number, radius: number): ((px: number, py: number, pz: number) => boolean) | null {
		const found = this.findHouse(x, z, eye);

		if (!found) {
			return null;
		}

		const {house, tile: {position}} = found;

		return (px, py, pz) => (
			isInSlab(house, px - position.x, pz - position.z, py, radius) ||
			isInSeenWall(house, px - position.x, pz - position.z, py, radius - 0.01) || this.isInWall(px, py, pz, radius)
		);
	}

	/** The townhouse around the point, whatever the height, for what sticks into it from next door */
	private findRow(tile: CollisionTile, localX: number, localZ: number): House | null {
		if (!this.hasUpstairs) {
			return null;
		}

		return tile.interiors?.find(({house}) => house?.key && isInFootprint(house, localX, localZ))?.house ?? null;
	}

	private isInWall(x: number, y: number, z: number, radius: number): boolean {
		let isHit = false;

		this.forEachNear(x, z, this.tileSize / 2, (grid, localX, localZ, tile) => {
			const row = this.findRow(tile, localX, localZ);

			for (const wall of getWallsAround(grid, localX, localZ, radius)) {
				if (isHit || isWallAway(wall, localX, localZ, radius)) {
					continue;
				}

				const {ax, az, bx, bz, bottom, top} = wall;

				if (y < bottom - radius || y > top + radius || !isWallThere(grid, wall)) {
					continue;
				}

				const [dx, dz] = [bx - ax, bz - az];
				const t = Math.max(0, Math.min(1, ((localX - ax) * dx + (localZ - az) * dz) / (dx * dx + dz * dz || 1)));

				isHit = Math.hypot(localX - ax - dx * t, localZ - az - dz * t) < radius - 0.01 && !isNextDoor(wall, row, ax + dx * t, az + dz * t);
			}
		});

		return isHit;
	}

	/**
	 * A place to wake up in: inside the opened house nearest to the point, looking at its door, which is not locked.
	 * Null while there is no opened house here
	 */
	public findHome(x: number, z: number, radius: number): {x: number; z: number; floorHeight: number; yaw: number} | null {
		let home: {x: number; z: number; floorHeight: number; yaw: number} = null;
		let state: DoorState = null;
		let least = Infinity;

		for (const tile of this.getTiles()) {
			for (const {door, floor, floorHeight} of tile.interiors ?? []) {
				const [doorX, doorZ] = [door.x + tile.position.x, door.z + tile.position.z];
				const distance = Math.hypot(doorX - x, doorZ - z);

				if (distance >= least) {
					continue;
				}

				const leaf = this.getDoors(tile).find(d => d.x === door.x && d.z === door.z);

				// Deep in the room is best, a small house has less of it
				for (const depth of [3, 2.5, 2, 1.5]) {
					const [localX, localZ] = [door.x + door.inX * depth, door.z + door.inZ * depth];
					const [px, pz] = [localX + tile.position.x, localZ + tile.position.z];
					const pushed = this.push(px, pz, floorHeight, radius);

					if (leaf && isOnFloor(localX, localZ, floor) && Math.hypot(pushed.x - px, pushed.z - pz) < 0.01) {
						home = {x: px, z: pz, floorHeight, yaw: Math.atan2(-door.inZ, -door.inX)};
						state = leaf.state;
						least = distance;
						break;
					}
				}
			}
		}

		if (state) {
			state.isLocked = false;
		}

		return home;
	}

	/** The opened room the point is in, with its front door, for those who live there (#292). Null outside */
	public findRoom(x: number, z: number): Room | null {
		for (const tile of this.getTiles()) {
			const {x: tileX, z: tileZ} = tile.position;

			for (const {door, floor, floorHeight, house} of tile.interiors ?? []) {
				const stairs = house?.storeys[1]?.hole;

				if (isOnFloor(x - tileX, z - tileZ, floor)) {
					const leaf = this.getDoors(tile).find(d => d.x === door.x && d.z === door.z);

					return {
						floorHeight,
						leaf,
						houseId: leaf?.houseId,
						door: {x: door.x + tileX, z: door.z + tileZ, inX: door.inX, inZ: door.inZ},
						// nobody stands on or under the stairs
						isFloor: (px, pz, withStairs = false): boolean => isOnFloor(px - tileX, pz - tileZ, floor) &&
							(withStairs || !(stairs && isInRing(px - tileX, pz - tileZ, stairs)))
					};
				}
			}
		}

		return null;
	}

	/** The ceiling of the opened room over the point, or null outside */
	public getCeilingHeight(x: number, z: number, feet: number): number | null {
		for (const tile of this.getTiles()) {
			for (const interior of tile.interiors ?? []) {
				if (Math.abs(interior.floorHeight - feet) < FloorReach &&
					isWithin(getBounds(interior), x - tile.position.x, z - tile.position.z) &&
					isOnFloor(x - tile.position.x, z - tile.position.z, interior.floor)) {
					return interior.ceilingHeight;
				}
			}
		}

		return null;
	}

	/** Like `getCeilingHeight`, and the wall over a doorway too: the camera must not pass through it */
	public getHeadroom(x: number, z: number, feet: number): number | null {
		return this.gatherHeadroom(x, z, feet, 0)(x, z);
	}

	/**
	 * `getHeadroom` for points up to `reach` from here, along each axis. The camera asks for some forty of them in every
	 * frame, and there are hundreds of doors in a tile (#617, #711)
	 */
	private gatherHeadroom(x: number, z: number, feet: number, reach: number): (px: number, pz: number) => number | null {
		const margin = this.tileSize / 2 + reach;
		/** In the order in which they count */
		const overhead: ((px: number, pz: number) => number | null)[] = [];
		const ceilings: typeof overhead = [];

		for (const tile of this.getTiles()) {
			const {x: tileX, z: tileZ} = tile.position;
			const localX = x - tileX;
			const localZ = z - tileZ;

			if (localX < -margin || localZ < -margin || localX > this.tileSize + margin || localZ > this.tileSize + margin) {
				continue;
			}

			for (const door of this.getDoors(tile)) {
				if (door.shutter && Math.abs(door.x - localX) + Math.abs(door.z - localZ) < HandleSearch + 2 * reach &&
					isRaised(door.shutter) && Math.abs(door.floorHeight - feet) < FloorReach) {
					overhead.push((px, pz) => {
						const {along, depth} = getShutterPlace(door, px - tileX, pz - tileZ);

						return Math.abs(along) < ShutterHalf && Math.abs(depth - 0.1) < DoorwayDepth ?
							door.floorHeight + ShutterHeadroom * door.scale : null;
					});
				}
			}

			for (const interior of tile.interiors ?? []) {
				const {door, floor, floorHeight, ceilingHeight} = interior;

				if (Math.abs(floorHeight - feet) >= FloorReach) {
					continue;
				}

				if (Math.abs(door.x - localX) < DoorwayDepth + reach && Math.abs(door.z - localZ) < DoorwayDepth + reach) {
					overhead.push((px, pz) => (
						Math.hypot(door.x - px + tileX, door.z - pz + tileZ) < DoorwayDepth ? floorHeight + DoorHeight : null
					));
				}

				const {minX, minZ, maxX, maxZ} = getBounds(interior);

				if (localX >= minX - reach && localX <= maxX + reach && localZ >= minZ - reach && localZ <= maxZ + reach) {
					ceilings.push((px, pz) => isOnFloor(px - tileX, pz - tileZ, floor) ? ceilingHeight : null);
				}
			}
		}

		const all = [...overhead, ...ceilings];

		return (px, pz) => {
			for (const getHeight of all) {
				const height = getHeight(px, pz);

				if (height !== null) {
					return height;
				}
			}

			return null;
		};
	}

	/**
	 * What is up to `reach` from here, along each axis, for whoever asks about many points at once: the walls and doors
	 * of the town are only gone through one time. Good for this frame
	 */
	public lookAround(x: number, z: number, feet: number, reach: number, radius: number): Surroundings {
		const near: {wall: Wall; tileX: number; tileZ: number}[] = [];

		this.forEachNear(x, z, this.tileSize / 2 + reach, (grid, localX, localZ, tile) => {
			for (const wall of getWallsAround(grid, localX, localZ, reach + radius)) {
				if (!isWallAway(wall, localX, localZ, reach + radius) && !isPassed(wall, feet) && isWallThere(grid, wall)) {
					near.push({wall, tileX: tile.position.x, tileZ: tile.position.z});
				}
			}
		});

		const trunks = this.getTrunks(x, z, reach + 1);
		const isTouched = (px: number, pz: number): boolean => (
			near.some(({wall, tileX, tileZ}) => (
				!isWallAway(wall, px - tileX, pz - tileZ, radius) && getWallDistance(wall, px - tileX, pz - tileZ) < radius
			)) || trunks.some(trunk => Math.hypot(px - trunk.x, pz - trunk.z) < trunk.radius + radius)
		);

		return {
			getHeadroom: this.gatherHeadroom(x, z, feet, reach),
			getWalls: () => near.map(({wall: {ax, az, bx, bz, bottom, top}, tileX, tileZ}) => (
				{ax: ax + tileX, az: az + tileZ, bx: bx + tileX, bz: bz + tileZ, bottom, top}
			)),
			isInWay: (px, pz): boolean => {
				if (!isTouched(px, pz)) {
					return false;
				}

				// corners, and the walls between two houses of a row
				const pushed = this.push(px, pz, feet, radius);

				return Math.hypot(pushed.x - px, pushed.z - pz) > 0.01;
			}
		};
	}

	/** Height of the highest roof over the point, or null under open sky */
	public getRoofHeight(x: number, z: number): number | null {
		let highest: number = null;

		this.forEachNear(x, z, this.tileSize / 2, (grid, localX, localZ) => {
			for (const [ax, ay, az, bx, by, bz, cx, cy, cz, owner] of grid.getRoofs(toCell(localX), toCell(localZ)) ?? []) {
				const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
				const u = ((bz - cz) * (localX - cx) + (cx - bx) * (localZ - cz)) / d;
				const v = ((cz - az) * (localX - cx) + (ax - cx) * (localZ - cz)) / d;

				if (u >= 0 && v >= 0 && u + v <= 1 && !(owner !== undefined && grid.isHidden(owner))) {
					const height = u * ay + v * by + (1 - u - v) * cy;
					highest = highest === null ? height : Math.max(highest, height);
				}
			}
		});

		return highest;
	}

	public isIndoors(x: number, z: number, ground: number): boolean {
		const roof = this.getRoofHeight(x, z);

		return roof !== null && roof > ground + MinRoofHeight;
	}

	/** The nearest dry point under open sky, for a click on a roof or on the sea */
	public findOutdoors(...from: Parameters<WalkCollision['findOutdoorsInSteps']>): {x: number; z: number} | null {
		return finish(this.findOutdoorsInSteps(...from));
	}

	/** The same, a place at a time: where nobody has walked yet the walls have to be sorted first (#711) */
	public *findOutdoorsInSteps(
		x: number, z: number, getGround: (x: number, z: number) => number | null, radius: number
	): Generator<void, {x: number; z: number} | null> {
		for (const tile of Array.from(this.getTiles())) {
			const [localX, localZ] = [x - tile.position.x, z - tile.position.z];
			const margin = this.tileSize / 2;

			if (localX >= -margin && localZ >= -margin && localX <= this.tileSize + margin && localZ <= this.tileSize + margin) {
				this.getGrid(tile);
				yield;
			}
		}

		// out of the middle of a big one it is farther
		const farthest = MaxSearchRadius + (this.getSite(x, z)?.reach ?? 0);

		for (let distance = 0; distance <= farthest; distance += SearchStep) {
			const count = Math.max(1, Math.ceil(distance * 2 * Math.PI / SearchStep));

			for (let i = 0; i < count; i++) {
				yield;

				const angle = i / count * 2 * Math.PI;
				const point = {x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance};

				if (this.getSite(point.x, point.z)) {
					continue;
				}

				const ground = this.isWet(point.x, point.z) ? null : getGround(point.x, point.z);

				if (ground === null || this.isIndoors(point.x, point.z, ground)) {
					continue;
				}

				// Room for the whole person, not only the middle
				const pushed = this.push(point.x, point.z, ground, radius);

				if (Math.hypot(pushed.x - point.x, pushed.z - point.z) < 0.01) {
					return point;
				}
			}
		}

		return null;
	}

	/** The landmark that takes the ground there, whether its walls have come or not */
	public getSite(x: number, z: number): Site | null {
		return this.sites.find(site => isOnSite(site, x, z)) ?? null;
	}

	/**
	 * Whether somebody on the ground of a landmark cannot walk off it: its walls came after them (#1459). On its steps or
	 * under its eaves one can, and is left alone. A few places at a time
	 */
	public *isShutInSteps(x: number, z: number, getGround: (x: number, z: number) => number | null, radius: number): Generator<void, boolean> {
		const site = this.getSite(x, z);
		const step = site?.reach > LongWay ? LongWayStep : WayStep;
		const seen = new Set(['0 0']);
		const todo = [[0, 0]];

		while (site && todo.length) {
			yield;

			const [i, j] = todo.pop();
			const from = {x: x + i * step, z: z + j * step};

			if (!isOnSite(site, from.x, from.z)) {
				return false;
			}

			const feet = getGround(from.x, from.z) ?? 0;

			for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
				const key = `${i + di} ${j + dj}`;
				const to = {x: from.x + di * step, z: from.z + dj * step};

				if (seen.has(key) || this.isWallBetween(from, to, feet)) {
					continue;
				}

				const pushed = this.push(to.x, to.z, feet, radius);
				const moved = Math.hypot(pushed.x - to.x, pushed.z - to.z);

				// it may touch a wall, but not be on the other side of it
				if (moved < 0.01 || moved < radius && !this.isWallBetween(from, pushed, feet)) {
					seen.add(key);
					todo.push([i + di, j + dj]);
				}
			}
		}

		return Boolean(site);
	}

	/** Whether one who walks straight on for a few steps meets a wall: those that `push` stops at, not a line at one height (#1459) */
	private isWallBetween(from: Place, to: Place, feet: number): boolean {
		const [dx, dz] = [to.x - from.x, to.z - from.z];
		let isBetween = false;

		this.forEachNear(from.x, from.z, this.tileSize / 2, (grid, x, z) => {
			for (const wall of getWallsAround(grid, x, z, Math.hypot(dx, dz))) {
				const {ax, az, bx, bz} = wall;
				// on which side of the way the ends of the wall are, and of the wall the ends of the way
				const [a, b] = [dx * (az - z) - dz * (ax - x), dx * (bz - z) - dz * (bx - x)];
				const [p, q] = [(bx - ax) * (z - az) - (bz - az) * (x - ax), (bx - ax) * (z + dz - az) - (bz - az) * (x + dx - ax)];

				isBetween ||= a * b <= 0 && p * q <= 0 && (a !== b || p !== q) && !isPassed(wall, feet) && isWallThere(grid, wall);
			}
		});

		return isBetween;
	}

	/** The tile that was asked about water last: nearly always the next one too */
	private waterTile: CollisionTile = null;

	/** Whether water is seen there (#699). A bridge or a pier over it is not water, and what is not loaded is not either */
	public isWet(x: number, z: number): boolean {
		const isOn = ({position, extrudedMesh}: CollisionTile): boolean => extrudedMesh &&
			x >= position.x && z >= position.z && x < position.x + this.tileSize && z < position.z + this.tileSize;

		if (!this.waterTile || !isOn(this.waterTile)) {
			this.waterTile = null;

			for (const tile of this.getTiles()) {
				if (isOn(tile)) {
					this.waterTile = tile;
					break;
				}
			}
		}

		const {water, position} = this.waterTile ?? {};

		return Boolean(water) && getMapmoor().readWaterMap(water, x - position.x, z - position.z);
	}

	/** Whether the water there is the sea (#1208), null where nothing is loaded yet */
	public isSea(x: number, z: number): boolean | null {
		if (!this.isWet(x, z)) {
			return this.waterTile ? false : null;
		}

		const {sea, position} = this.waterTile;

		return Boolean(sea) && readSeaCells(sea, x - position.x, z - position.z, this.tileSize);
	}

	private readonly asksWet = (x: number, z: number): boolean => this.isWet(x, z);

	/** Too deep to stand in or to drive through: the one rule for all that moves on the ground, see `lib/game/water.ts` */
	public isDeep(x: number, z: number): boolean {
		// `isWet` finds the tile
		return this.isWet(x, z) && (
			getMapmoor().readWallWater(this.waterTile.water, x - this.waterTile.position.x, z - this.waterTile.position.z) ||
			isDeepWater(this.asksWet, x, z, MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(x, z).lat))
		);
	}

	/** Like `push` for somebody on foot who comes from `from`: deep water stops them too, unless they are on a floor over it */
	public pushOnFoot(from: Place, x: number, z: number, feet: number, radius: number): Place {
		const pushed = this.keepOutOfSlits(from, this.push(x, z, feet, radius), feet, radius);

		if (!this.isDeep(pushed.x, pushed.z) || this.getFloorHeight(pushed.x, pushed.z, feet) !== null) {
			return pushed;
		}

		const along = stepByWater(from, pushed, (px, pz) => this.isDeep(px, pz));

		return along.x === from.x && along.z === from.z ? along : this.push(along.x, along.z, feet, radius);
	}

	/**
	 * A slit between two houses narrower than the body is not gone into (#910): the walls only push sideways there, so
	 * a step along it was free. Who is in one already walks as before, to get out
	 */
	private keepOutOfSlits(from: Place, to: Place, feet: number, radius: number): Place {
		if (!this.isSqueezed(to, feet, radius) || this.isSqueezed(from, feet, radius)) {
			return to;
		}

		// along the front of the houses, past the mouth of the slit
		for (const [x, z] of [[to.x, from.z], [from.x, to.z]]) {
			const slid = this.push(x, z, feet, radius);

			if (!this.isSqueezed(slid, feet, radius)) {
				return slid;
			}
		}

		return {x: from.x, z: from.z};
	}

	/** Whether a wall is still this much inside the circle, under the open sky: indoors the tight spots are left alone */
	private isSqueezed({x, z}: Place, feet: number, radius: number): boolean {
		let isSqueezed = false;
		const least = radius - radius * SlitSlack;

		this.forEachNear(x, z, this.tileSize / 2, (grid, localX, localZ, tile) => {
			const row = this.findRow(tile, localX, localZ);

			for (const wall of getWallsAround(grid, localX, localZ, radius)) {
				if (isSqueezed || isWallAway(wall, localX, localZ, least) || isPassed(wall, feet) || !isWallThere(grid, wall)) {
					continue;
				}

				const {ax, az, bx, bz} = wall;
				const [dx, dz] = [bx - ax, bz - az];
				const t = Math.max(0, Math.min(1, ((localX - ax) * dx + (localZ - az) * dz) / (dx * dx + dz * dz || 1)));

				isSqueezed = Math.hypot(localX - ax - dx * t, localZ - az - dz * t) < least &&
					!isNextDoor(wall, row, ax + dx * t, az + dz * t);
			}
		});

		return isSqueezed && this.getRoofHeight(x, z) === null;
	}

	/** Moves a circle standing at this height out of the walls it touches */
	public push(x: number, z: number, feet: number, radius: number): {x: number; z: number} {
		const point = {x, z};

		this.forEachNear(x, z, this.tileSize / 2, (grid, _x, _z, tile) => {
			const localX = point.x - tile.position.x;
			const localZ = point.z - tile.position.z;
			const walls = getWallsAround(grid, localX, localZ, radius);
			const row = this.findRow(tile, localX, localZ);
			let px = localX;
			let pz = localZ;

			// More than one pass: pushed out of one wall in a corner, the person can land inside the next
			for (let pass = 0; pass < 3; pass++) {
			const [passX, passZ] = [px, pz];

			for (const wall of walls) {
				// Asked for a dozen points in every frame, with thousands of walls in a cell, and nearly all of them out of reach (#598)
				if (isWallAway(wall, px, pz, radius) || isPassed(wall, feet) || !isWallThere(grid, wall)) {
					continue;
				}

				const {ax, az, bx, bz} = wall;

				const dx = bx - ax;
				const dz = bz - az;
				const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
				const offsetX = px - ax - dx * t;
				const offsetZ = pz - az - dz * t;
				const distance = Math.hypot(offsetX, offsetZ);

				if (distance < radius && isNextDoor(wall, row, ax + dx * t, az + dz * t)) {
					continue;
				}

				if (distance > 1e-6 && distance < radius) {
					px += offsetX / distance * (radius - distance);
					pz += offsetZ / distance * (radius - distance);
				} else if (distance <= 1e-6) {
					// Dead centre on the wall line: out along its normal, either side beats inside the wall
					const length = Math.hypot(dx, dz) || 1;

					px += -dz / length * radius;
					pz += dx / length * radius;
				}
			}

			// Touches nothing: the next pass would find the same
			if (px === passX && pz === passZ) {
				break;
			}
			}

			point.x = tile.position.x + px;
			point.z = tile.position.z + pz;
		});

		for (const trunk of this.getTrunks(point.x, point.z, 1)) {
			const [dx, dz] = [point.x - trunk.x, point.z - trunk.z];
			const distance = Math.hypot(dx, dz);
			const apart = trunk.radius + radius;

			if (distance > 1e-6 && distance < apart) {
				point.x += dx / distance * (apart - distance);
				point.z += dz / distance * (apart - distance);
			}
		}

		return point;
	}

	/** Whether a straight line between two points, `y` in map height, meets no wall. Doors count the way they stand */
	public isClear(
		from: {x: number; y: number; z: number}, to: {x: number; y: number; z: number}, isOverFurniture: boolean = false
	): boolean {
		let isClear = true;

		this.forEachNear(from.x, from.z, this.tileSize / 2, (grid, ax, az) => {
			const dx = to.x - from.x;
			const dz = to.z - from.z;
			const steps = Math.ceil(Math.hypot(dx, dz) / LineStep) || 1;
			const walls = new Set<Wall>();

			for (let i = 0; i <= steps; i++) {
				grid.getWalls(toCell(ax + dx * i / steps), toCell(az + dz * i / steps))?.forEach(wall => walls.add(wall));
			}

			for (const {ax: wx, az: wz, bx, bz, bottom, top, isThere, thing, owner, isFurniture} of walls) {
				if (thing && thing.buffer[thing.at + 3] === 0 || isFurniture && isOverFurniture) {
					continue;
				}

				if (!isClear || isThere && !isThere()) {
					continue;
				}

				const ex = bx - wx;
				const ez = bz - wz;
				const cross = dx * ez - dz * ex;

				if (Math.abs(cross) < 1e-9) {
					continue;
				}

				// how far along the line, and how far along the wall
				const along = ((wx - ax) * ez - (wz - az) * ex) / cross;
				const across = ((wx - ax) * dz - (wz - az) * dx) / cross;
				const y = from.y + (to.y - from.y) * along;

				isClear = !(along > 0 && along < 1 && across >= 0 && across <= 1 && y > bottom && y < top &&
					!(owner !== undefined && grid.isHidden(owner)));
			}
		});

		return isClear;
	}

	/**
	 * Whether the light reaches a point at the height of the chest or the hands. Houses are in its way, trees are not
	 * @param toLight of length 1
	 */
	public isLit(point: {x: number; y: number; z: number}, toLight: {x: number; y: number; z: number}): boolean {
		if (toLight.y <= 0) {
			return false;
		}

		const along = (distance: number): {x: number; y: number; z: number} => ({
			x: point.x + toLight.x * distance, y: point.y + toLight.y * distance, z: point.z + toLight.z * distance
		});

		if (!this.isClear(point, along(ShadeReach))) {
			return false;
		}

		// No wall in between, but maybe a ceiling: is there still a house overhead where the light comes through its height?
		const ceiling = along(Math.min(ShadeReach, CeilingAbove / toLight.y));
		const roof = this.getRoofHeight(ceiling.x, ceiling.z);

		return roof === null || roof < ceiling.y;
	}
}
