import type {Loaded, MapmoorName} from "../../mapmoor/loader.js";

// The shared map code (docs/mapmoor-release.md). The page and every worker get the same release before the first tile;
// app/world/worker/mapmoorLoad.ts and WorkerInstance.ts put it here.

/** Every function of it the game calls. A release that lacks one is not used */
export const MapmoorNeeds = [
	'classifyGround', 'parseGroundChoices', // reading map tiles and OSM tags (lib/tile-processing/vector)
	'createVectorTileSource', 'createVectorTileReader', 'readVectorTileLayers', 'convertCommandsToPolygon', 'decodeVectorTile', 'getBuildingParams',
	// what lines and bare ground are by their neighbours (tile3d/judgedLines.ts)
	'getSurroundings', 'getTilesToAsk', 'getNeighbourTileTypes', 'typeLines', 'measureLand', 'typeGround', 'getSurroundingRules', 'adjustRules',
	// whether a place is in a town, in a village or neither (tile3d/villageRoads.ts)
	'getSettlement', 'getSettlementTilesToAsk',
	// what is built into the land (lib/earthworks)
	'createEarthworks', 'createEarthworksMap', 'getFirstCell', 'createBumps', 'getRoadStrips', 'loadLandHeights',
	'loadFineLand', 'getCornerWeights', 'getBuildingPads', 'getKeptGround',
	// the heights of the land (app/terrain)
	'createHeightSource', 'createTerrariumSource', 'createHeightLoader', 'createHeightProvider', 'createExtraLand',
	// where snow lies (app/three/SnowCover.ts)
	'createSnowMap',
	// how old ground looks from place to place (app/three/GroundTones.ts)
	'getYearlyRain', 'getHarbourLight',
	// what lies along the water (lib/tile-processing/tile3d)
	'getShoreOnTile', 'moveShore', 'createTileCoast', 'layQuays', 'createWaterFlow', 'createShoreGround', 'getQuayWalls', 'getQuayFittings',
	'levelSea', 'extendSeaToWalls', 'getWaterMap', 'readWaterMap', 'readWallWater',
	'createSeaWalls', 'getSeaWallTypes',
	'createDitches', 'digDitches', 'createRoadBarriers', 'isDitchGround', 'getShoreMarks', 'getBarrierTypes', 'stackArmour', 'stampArmour',
	// roads and what stands along them, and all that is laid on the ground (lib/tile-processing/tile3d)
	'createMapObjects', 'createPowerlines', 'createBanks', 'createRoadSurface', 'createStreet', 'createRoadWalls', 'createRoadSpace', 'createMapRoadSpace',
	'movePolesOffRoads', 'keepOffRoads', 'createGroundBuilder', 'useEarthworks', 'isCellChanged', 'cutInCell', 'getPolygonTools', 'isInTaiwan',
	// outdoor stairs step by step, and who stands on them (app/controls/WalkCollision.ts)
	'createStairs', 'createStairFinder',
	// the lanes cars drive on: the graph in the tiles, joined together on the page (lib/game/laneTraffic.ts)
	'createLaneGraph', 'packLaneGraph', 'unpackLaneGraph', 'joinLaneGraphs',
	// where cars stand on parking lots (lib/game/parking.ts)
	'layoutParkingLot',
	// bridges: which ways have one (in the tiles), the decks and who stands on them (app/three/bridges.ts)
	'getRoadBridges', 'getFootbridges', 'isInWater', 'buildBridgeDecksInSteps', 'getBridgePlacesBeyond', 'createDeckIndex', 'getDeckEdge', 'getDeckWalk',
	'getParapetSpans', 'getRailSpan', 'getHungDecks', 'getBridgeMarks', 'getLanePaint',
	// the edges of freeways: barriers and shoulders (app/three/bridges.ts, highways.ts)
	'getMotorways', 'getMotorwayEdgesInSteps', 'getDeckOuterEdge',
	// buildings and the areas of the map, and the houses made of the game's parts
	'planTown', 'createAreas', 'createJunctions', 'createHouses', 'setSkeletonBuilder',
	// where the dense wood has room to stand (tile3d/forestRoom.ts)
	'getForestRoom', 'readForestRoom', 'getForestRoomGrid',
	// and which trees a wood is of (app/three/forestKinds.ts)
	'readForestType', 'getForestStands', 'getForestTypes', 'getForestTypeGrid',
	// the one rule for doors, shutters and windows (#1203)
	'fitOpenings', 'findOpeningFaults', 'findPaintedWindows', 'paintOverWindows',
	// where something may hang on a wall or stand on a roof (tile3d/fittings.ts)
	'findWallPlaces',
	// what may be put on a surface (three/landCover.ts), and beside or on what takes up room there (three/OccupiedGround.ts)
	'getSurface', 'mayStand', 'createOccupied', 'getOccupant', 'createDitchLines', 'clearWeedClumps'
] as const satisfies readonly MapmoorName[];

export type MapmoorApi = Loaded<typeof MapmoorNeeds[number]>['api'];

let api: MapmoorApi = null;
const waiting: ((release: MapmoorApi) => void)[] = [];

export function setMapmoor(release: MapmoorApi): void {
	api = release;
	waiting.splice(0).forEach(call => call(release));
}

/** Calls with the map code, at once when it is there */
export function onMapmoor(call: (release: MapmoorApi) => void): void {
	if (api) {
		call(api);
	} else {
		waiting.push(call);
	}
}

/** For what may be asked before the map code has come, like the heights and the small map of the page */
export function whenMapmoor(): Promise<MapmoorApi> {
	return new Promise(resolve => onMapmoor(resolve));
}

export default function getMapmoor(): MapmoorApi {
	if (!api) {
		throw new Error('Mapmoor is not loaded yet');
	}

	return api;
}
