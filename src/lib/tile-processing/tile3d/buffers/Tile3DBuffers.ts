import type {TileFittings} from "~/lib/tile-processing/tile3d/fittings";
import type {EarthworksBuffers} from "../../../../../mapmoor/earthworks";
import type {GroundSource} from "~/lib/tile-processing/tile3d/groundMaterials";
import type {FarGeometry} from "~/lib/tile-processing/tile3d/features/Tile3DProjectedGeometry";

export interface BoundingBox {
	minX: number;
	minY: number;
	minZ: number;
	maxX: number;
	maxY: number;
	maxZ: number;
}

export interface Tile3DBuffersExtruded {
	positionBuffer: Float32Array;
	uvBuffer: Float32Array;
	normalBuffer: Float32Array;
	textureIdBuffer: Uint8Array;
	colorBuffer: Uint8Array;
	idBuffer: Uint32Array;
	offsetBuffer: Uint32Array;
	localIdBuffer: Uint32Array;
	/** One per building, in the order of `idBuffer`: 1 where `flagBuilding` of the game said yes (hooks.ts) */
	flagBuffer: Uint8Array;
	/** One per building, in the order of `idBuffer`: the height of its ground floor (mapmoor#69), NaN where the map did not say. Left out by old tiles */
	floorBuffer?: Float32Array;
	boundingBox: BoundingBox;
}

export interface Tile3DBuffersProjected {
	positionBuffer: Float32Array;
	normalBuffer: Float32Array;
	uvBuffer: Float32Array;
	textureIdBuffer: Uint8Array;
	/** See `Tile3DProjectedGeometry`. Null where no water runs */
	flowBuffer: Int8Array;
	/** Which vertices come from which map object. The rest the game laid itself */
	sources?: (GroundSource & {start: number; count: number})[];
	/** All of it once more for the distance, null where that would be the same */
	far?: FarGeometry | null;
	boundingBox: BoundingBox;
}

export interface Tile3DBuffersHugging {
	positionBuffer: Float32Array;
	normalBuffer: Float32Array;
	uvBuffer: Float32Array;
	textureIdBuffer: Uint8Array;
	/** See `Tile3DBuffersProjected` */
	far?: FarGeometry | null;
	boundingBox: BoundingBox;
}

export interface Tile3DTerrainMask {
	positionBuffer: Float32Array;
}

export interface Tile3DBuffersLabels {
	position: Float32Array;
	priority: Float32Array;
	text: string[];
	boundingBox: BoundingBox;
}

export interface Tile3DBuffersInstance {
	interleavedBufferLOD0: Float32Array;
	interleavedBufferLOD1: Float32Array;
}

export default interface Tile3DBuffers {
	extruded: Tile3DBuffersExtruded;
	projected: Tile3DBuffersProjected;
	hugging: Tile3DBuffersHugging;
	terrainMask: Tile3DTerrainMask;
	labels: Tile3DBuffersLabels;
	instances: Record<string, Tile3DBuffersInstance>;
	roads: Float32Array;
	/** See `packLanes` in hooks.ts */
	lanes?: Float32Array | null;
	/** See `packParking` in hooks.ts */
	parking?: Float32Array | null;
	/** Null where nothing was built into the land */
	earthworks: EarthworksBuffers;
	/** See `forestRoom.ts` */
	forestRoom: Uint8Array | null;
	/** See mapmoor's `readForestType` */
	forestTypes?: Uint8Array | null;
	/** See `trenches.ts` */
	trenches: Float32Array | null;
	trenchDepths?: Float32Array | null;
	/** See mapmoor's `getWaterMap` */
	water: Uint8Array | null;
	/** See `lib/scenery/sea.ts` */
	sea?: Uint8Array | null;
	/** See `solidWalls.ts` */
	seaWalls?: Float32Array | null;
	/** On top of the walls beside roads (mapmoor#162), see `app/controls/ledges.ts` */
	ledges?: Float32Array | null;
	/** `stands` of mapmoor's `createStairs` */
	stairs?: Float32Array | null;
	/** See mapmoor's bridges.d.ts */
	bridges: Float32Array | null;
	/** See mapmoor's motorways.d.ts */
	motorways?: Float32Array | null;
	/** See `fittings.ts`. On the page only: they come after the tile */
	fittings?: Promise<TileFittings | null>;
}