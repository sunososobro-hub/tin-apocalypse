import Config from "~/app/Config";
import {isOnLandmarkSite} from "~/app/world/landmarks/list";
import {getLandmarkKey} from "~/app/world/landmarks/taipei101";
import {getRoadRank} from "~/lib/game/cars";
import {hasLanes, packCarLanes} from "~/lib/game/carLanes";
import getHouseLevels from "~/lib/game/houseLevels";
import {NonHomeKinds} from "~/lib/game/households";
import {packBays} from "~/lib/game/parking";
import {CarRoads, getHighway, packRoads} from "~/lib/game/traffic";
import {getOwnWays, isBelowLineLandmark, isOnLineLandmark, isPastDecks, moveOntoDeck} from "~/lib/scenery/landmarks";
import {getLineRail, getLineTown, isOnStation, LineData} from "~/lib/scenery/train";
import getMapmoor from "~/lib/mapmoor";
import type {TileHooks, TileRoad} from "~/lib/tile-processing/tile3d/hooks";
import type {Tile3DProviderParams} from "~/lib/tile-processing/tile3d/providers/Tile3DFromVectorProvider";

const Towns: WeakMap<LineData, ReturnType<typeof getLineTown>> = new WeakMap();
const getTown = (line: LineData): ReturnType<typeof getLineTown> => {
	if (!Towns.has(line)) {
		Towns.set(line, getLineTown(line));
	}

	return Towns.get(line);
};

/** The roads cars drive on (#24) */
/** One lookup for all tiles of a worker */
const Rails: WeakMap<LineData, ReturnType<typeof getLineRail>> = new WeakMap();
const getRail = (line: LineData): ReturnType<typeof getLineRail> => {
	if (!Rails.has(line)) {
		Rails.set(line, getLineRail(line));
	}

	return Rails.get(line);
};

const packCarRoads = (roads: TileRoad[]): Float32Array => packRoads(roads
	.filter(({roadClass}) => CarRoads.includes(roadClass))
	.map(({points, half, oneway, roadClass, isBridge, material}) => ({
		points, half, oneway, rank: getRoadRank(roadClass), isBridge, hasLanes: hasLanes(roadClass, material),
		highway: getHighway(roadClass)
	})));

const packLanes: TileHooks['packLanes'] = (graph, roads, scale) => packCarLanes(
	graph(), roads.filter(({roadClass, material}) => hasLanes(roadClass, material)), scale, getMapmoor().packLaneGraph
);

/**
 * What this game wants of the map code, which knows nothing of the game (#1044). Used in the worker: no page here
 * @param hasLandmarks the buildings with a model of their own are drawn (#462, #466)
 * @param hasTrain the scenery train has stations of its own (#1163)
 * @param line the line it drives, where it is driven: the map's rail along it is left out
 * @param hasLineLandmarks there are landmarks beside that line, train or not (#1356)
 */
export function getGameParams(hasLandmarks: boolean, hasTrain: boolean = false, line: LineData = null, hasLineLandmarks: boolean = false): Partial<Tile3DProviderParams> {
	const sites = [
		...(hasLandmarks && getLandmarkKey() ? [isOnLandmarkSite] : []),
		...(hasTrain ? [(x: number, z: number): boolean => isOnStation(x, z)] : []),
		...(hasLineLandmarks ? [isOnLineLandmark] : [])
	];
	const town = line ? getTown(line) : null;

	return {
		smoothNormalsAngle: Config.BuildingSmoothNormalsThreshold,
		hooks: {
			packRoads: packCarRoads,
			// Which way they turn (#1324)
			packLanes,
			// Where they stand off the street
			packParking: (lots, roads, scale) => packBays(lots, roads, scale, getMapmoor()),
			// Nobody lives there (#30)
			flagBuilding: kind => NonHomeKinds.includes(kind),
			// Houses of 綠島 are low (#1189)
			getHouseLevels,
			isTaken: sites.length ? (x: number, z: number): boolean => sites.some(isThere => isThere(x, z)) : null,
			...(line ? {isReplacedRail: getRail(line), ...town} : {}),
			...(hasLineLandmarks ? {
				isBare: (x: number, z: number): boolean => isOnLineLandmark(x, z) || !!town?.isBare(x, z),
				isCrossed: (ring: [number, number][]): boolean => isBelowLineLandmark(ring) || !!town?.isCrossed(ring),
				ownDecks: {ways: getOwnWays(''), moveTo: moveOntoDeck, isPast: isPastDecks}
			} : {})
		}
	};
}
