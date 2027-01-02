import type {TileFittings} from "~/lib/tile-processing/tile3d/fittings";
import type {EarthworksBuffers} from "../../../../../mapmoor/earthworks";
import Tile3DExtrudedGeometry from "~/lib/tile-processing/tile3d/features/Tile3DExtrudedGeometry";
import Tile3DProjectedGeometry from "~/lib/tile-processing/tile3d/features/Tile3DProjectedGeometry";
import Tile3DInstance from "~/lib/tile-processing/tile3d/features/Tile3DInstance";
import Tile3DHuggingGeometry from "~/lib/tile-processing/tile3d/features/Tile3DHuggingGeometry";
import Tile3DLabel from "~/lib/tile-processing/tile3d/features/Tile3DLabel";
import Tile3DTerrainMaskGeometry from "~/lib/tile-processing/tile3d/features/Tile3DTerrainMaskGeometry";

export default interface Tile3DFeatureCollection {
	x: number;
	y: number;
	zoom: number;
	extruded: Tile3DExtrudedGeometry[];
	projected: Tile3DProjectedGeometry[];
	hugging: Tile3DHuggingGeometry[];
	terrainMask: Tile3DTerrainMaskGeometry[];
	labels: Tile3DLabel[];
	instances: Tile3DInstance[];
	/** What `packRoads` of the game made of the roads (hooks.ts) */
	roads?: Float32Array;
	/** What `packLanes` of the game made of the lanes. Null without any */
	lanes?: Float32Array;
	/** What `packParking` of the game made of the parking lots. Null without any */
	parking?: Float32Array;
	/** How roads change the land; not there where they do not */
	earthworks?: EarthworksBuffers;
	/** Where the dense wood stands, see `forestRoom.ts`. Null without a wood, or when single trees stand for it */
	forestRoom?: Uint8Array;
	/** What kind of wood it is, for mapmoor's `readForestType`. Null where nobody says */
	forestTypes?: Uint8Array | null;
	/** Where a ditch opens the land, see `trenches.ts`. Null without any */
	trenches?: Float32Array;
	/** Meters from the land to the bed, for each triangle of `trenches` */
	trenchDepths?: Float32Array;
	/** Where water is seen, see mapmoor's `getWaterMap`. Null without any */
	water?: Uint8Array;
	/** Which of the water is the sea, see `lib/scenery/sea.ts`. Null without any */
	sea?: Uint8Array;
	/** See `solidWalls.ts` */
	seaWalls?: Float32Array;
	/** On top of the walls beside roads (mapmoor#162), see `app/controls/ledges.ts` */
	ledges?: Float32Array;
	/** Where one stands on the outdoor stairs, see mapmoor's `createStairs`. Null without any */
	stairs?: Float32Array;
	/** The roadway bridges, see mapmoor's bridges.d.ts */
	bridges?: Float32Array;
	/** Its freeways, see mapmoor's motorways.d.ts */
	motorways?: Float32Array;
	/** Works out what hangs on the plain blocks, see `fittings.ts`: takes a while, and nobody waits for it. Null where nothing does */
	getFittings?: () => Promise<TileFittings | null>;
}