import type {Underpass} from "~/app/world/train/clearDecks";
import type {DeckIndex} from "../../../mapmoor/bridges";
import type {MotorwayEdges} from "../../../mapmoor/motorways";
import SystemManager from "~/app/SystemManager";
import Vec2 from "~/lib/math/Vec2";
import createFlatMap from "~/app/three/flatMap";
import createPeople from "~/app/three/people";
import createBlood from "~/app/three/blood";
import createFootprints from "~/app/three/footprints";
import createHouseMarks from "~/app/three/houseMarks";
import createDriveEffects from "~/app/three/driveEffects";
import createGlass from "~/app/three/glass";
import createTongue from "~/app/three/tongue";
import createWoodChips from "~/app/three/woodChips";
import createTiltedScooters from "~/app/three/tiltedScooters";
import createMotorcycles from "~/app/three/motorcycles";
import createGrass from "~/app/three/grass";
import type {GroundPiece} from "~/app/three/grassLand";
import createHands from "~/app/three/hands";
import createHeldGun from "~/app/three/heldGun";
import createCars from "~/app/three/cars";
import createCockpit from "~/app/three/cockpit";
import createScooterCockpit from "~/app/three/scooterCockpit";
import createInteriors from "~/app/three/interiors";
import createShutters from "~/app/three/shutters";
import createStreetLights, {HighwayLamps} from "~/app/three/streetLights";
import createFlashlight from "~/app/three/flashlight";
import createCarFires from "~/app/three/carFires";
import createLandmarks from "~/app/three/landmarks";
import createLineLandmarks from "~/app/three/lineLandmarks";
import createTemple from "~/app/three/temple";
import createFolkThings from "~/app/three/folkThings";
import createIslandKtv from "~/app/three/islandKtv";
import createIslandPlay from "~/app/three/islandPlay";
import createIslandShows from "~/app/three/islandShows";
import createTown from "~/app/three/town";
import createBridges from "~/app/three/bridges";
import createHighways from "~/app/three/highways";
import createTrenches from "~/app/three/trenches";
import createSeaWaves from "~/app/three/seaWaves";
import createSeabed from "~/app/three/seabed";
import createGarden from "~/app/three/garden";
import createTrain from "~/app/three/train";
import createBodycam from "~/app/three/bodycam";
import createMist from "~/app/three/mist";
import createSnow from "~/app/three/snow";
import createGroundMarks from "~/app/three/groundMarks";
import type SnowCover from "~/app/three/SnowCover";
import createRain from "~/app/three/rain";
import Tile from "~/app/objects/Tile";
import GroundHeights from "~/app/three/GroundHeights";
import BuiltUpLand from "~/app/three/BuiltUpLand";
import OccupiedGround from "~/app/three/OccupiedGround";
import createForest from "~/app/three/forest";
import createBank from "~/app/three/bank";
import PictureQuality from "~/app/three/PictureQuality";
import MapMaterials, {ViewUniforms} from "~/app/three/materials";

/** The colors of the sky, linear */
export interface SkyUniforms {
	horizon: any;
	zenith: any;
	/** What the ground throws back up */
	ground: any;
	/** Height of the land around the camera */
	base: any;
	/** What light from sunlit ground makes of something in the open, for materials with `fog: false`: 1 while the whole picture gets it afterwards (#1411) */
	bounced?: any;
}

/** What a part of the picture gets to work with */
export interface ThreeContext {
	renderer: any;
	scene: any;
	camera: any;
	/** For things that belong to no tile: placed in Mercator meters, as `Tile.position`, and kept in place when the pivot moves */
	world: any;
	/** Uniforms that change with the frame: time, camera, lit windows */
	view: ViewUniforms;
	/** The mesh of the land, to give it an opening (#1156); null where that cannot be done */
	openableLand: any;
	/** Mercator meters of the scene's origin */
	pivot: Vec2;
	/** How much of the picture is the flat map, 0 to 1 */
	mapShare: number;
	sun: any;
	skyLight: any;
	/** For what mirrors it */
	sky: SkyUniforms;
	materials: MapMaterials;
	/** The height of the ground, also for the processor */
	heights: GroundHeights;
	/** How much snow lies where (#1292) */
	snow: SnowCover;
	/** Which land is built up, and which is wood */
	builtUp: BuiltUpLand;
	/** What takes up room there: ask `occupied.mayStand` before putting anything on the ground, after `occupied.prepare` for its tile */
	occupied: OccupiedGround;
	/** The CSMShadowNode, null without shadows */
	shadows: any;
	/** How much a slow graphics card is spared: `quality.onChange` */
	quality: PictureQuality;
	/** For work that need not be done at once: `work.add(function*() {...})` with a `yield` every few milliseconds */
	work: PartmoorBudget;
	/** For what comes in the middle of the game: `await warmup.prepare(mesh)`, then into the scene. What `addTile` adds is prepared with the tile */
	warmup: PartmoorWarmup;
	systemManager: SystemManager;
	/** Another material for the pages of areas (fields, sand, paving) within reach of a place, Mercator meters; null: all have their own again */
	wearSurface(material: any, x?: number, z?: number, reach?: number): void;
	/** Snow or sand that takes the track of a tyre itself (groundMarks.ts): no rubber stays on it. Mercator meters */
	isSoft?: (x: number, z: number) => boolean;
	/** What bridges have to clear, once something runs below them: the scenery train (#1163). `version` counts up when it moved */
	underpass?: {version: () => number; road: Underpass; foot: Underpass};
	/** The edges of the freeways around, and all decks there, as `bridges.ts` drew them last; null without any (#1440). `version` counts up */
	highways?: {edges: MotorwayEdges; decks: DeckIndex; scale: number; version: number} | null;
	/** Their lamps, for the light of them: see `HighwayLamps` in streetLights.ts */
	highwayLamps?: HighwayLamps;
}

/** One kind of thing on the map, in a file of its own. How to add one: docs/engine-three.md */
export interface ThreePart {
	/** Before every frame. Seconds since the last one */
	update?(deltaTime: number): void;
	/** After the picture of the town, for what lies on top of it: render with `renderer`, which keeps what is there */
	draw?(): void;
	/** A tile has arrived. What is added to `group` is in tile coordinates (x north, z east) and goes away with it. `ground` is what the map has on the ground there, roads and lawns and water, until the tile goes */
	addTile?(tile: Tile, group: any, ground: GroundPiece[]): void;
	/** Free geometries here; the group is already out of the scene */
	removeTile?(tile: Tile, group: any): void;
}

/** One line for each: the name its time has in the performance record (#598), and what makes it */
export const ThreeParts: [string, (context: ThreeContext) => ThreePart][] = [
	['樹林', createForest],
	['土坡', createBank],
	['草', createGrass],
	['平面地圖', createFlatMap],
	['人', createPeople],
	['血', createBlood],
	['腳印', createFootprints],
	['獵人耳', createHouseMarks],
	['手', createHands],
	['槍', createHeldGun],
	['車', createCars],
	['車內', createCockpit],
	['機車龍頭', createScooterCockpit],
	['倒車', createTiltedScooters],
	['重機', createMotorcycles],
	['房間', createInteriors],
	['鐵捲門', createShutters],
	['路燈', createStreetLights],
	['手電筒', createFlashlight],
	['燒車', createCarFires],
	['地標', createLandmarks],
	['沿線地標', createLineLandmarks],
	['街區', createTown],
	['廟', createTemple],
	['島上的東西', createFolkThings],
	['島上的玩法', createIslandPlay],
	['島上的戲', createIslandShows],
	['包廂點歌', createIslandKtv],
	['橋', createBridges],
	['國道', createHighways],
	['水溝', createTrenches],
	// after the ditches, which choose the material of the land too
	['踩痕', createGroundMarks],
	['海浪', createSeaWaves],
	['海底', createSeabed],
	['水下世界', createGarden],
	['列車', createTrain],
	['霧', createMist],
	['雪', createSnow],
	['雨', createRain],
	['行車效果', createDriveEffects],
	['玻璃', createGlass],
	['舌頭', createTongue],
	['木屑', createWoodChips],
	// last: it bends all that was drawn before
	['密錄器', createBodycam]
];
