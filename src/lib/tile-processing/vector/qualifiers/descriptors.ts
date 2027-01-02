import Vec2 from "~/lib/math/Vec2";
import Vec3 from "~/lib/math/Vec3";

/** The smallest box around an area */
export type OMBBResult = [Vec2, Vec2, Vec2, Vec2];

type TreeType = 'genericBroadleaved' | 'genericNeedleleaved' | 'beech' | 'fir' | 'linden' | 'oak';

export type SeaBarrierKind = 'breakwater' | 'groyne' | 'seawall';

export interface VectorNodeDescriptor {
	type?: 'tree' | 'rock' | 'hydrant' | 'transmissionTower' | 'utilityPole' | 'artwork' | 'adColumn' | 'windTurbine' |
	'bench' | 'picnicTable' | 'busStop' | 'memorial' | 'statue' | 'sculpture' | 'trafficSignals';
	treeType?: TreeType;
	direction?: number;
	height?: number;
	minHeight?: number;
}

export interface VectorPolylineDescriptor {
	type: 'path' | 'fence' | 'wall' | 'powerLine' | 'waterway' | 'seaBarrier';
	/** A wall against the sea (`wall=seawall`), mapmoor's `createSeaWalls` */
	isSeaWall?: boolean;
	barrierKind?: SeaBarrierKind;
	material?: string;
	pathType?: 'roadway' | 'footway' | 'cycleway' | 'railway' | 'tramway' | 'runway';
	/** OSM highway value of a footway */
	pathClass?: string;
	waterwayType?: string;
	/** `width` of a waterway is the map's, not the usual one of its type */
	hasMappedWidth?: boolean;
	/** What it is by its neighbours: `judgedLines.ts` */
	judged?: {rule: string; type: string; confidence: number; width?: number; waterDepth?: number; material?: string; partOf?: 'quay'; isAsMapped?: boolean};
	wallType?: 'stone' | 'concrete' | 'hedge';
	/** OSM highway value of a roadway */
	roadClass?: string;
	/** The surface tag as the map has it, see `groundMaterials.ts` */
	surface?: string;
	pathMaterial?: 'asphalt' | 'concrete' | 'dirt' | 'sand' | 'gravel' | 'cobblestone' | 'wood';
	isRoadwayMarked?: boolean;
	/** False: lines along the edges only */
	hasCenterLine?: boolean;
	fenceMaterial?: 'wood' | 'chainLink' | 'metal' | 'concrete';
	width?: number;
	height?: number;
	minHeight?: number;
	lanesForward?: number;
	lanesBackward?: number;
	side?: 'both' | 'left' | 'right';
}

export interface VectorAreaDescriptor {
	label?: string;
	type: 'building' | 'buildingPart' | 'asphalt' | 'roadwayIntersection' | 'pavement' | 'water' | 'farmland' |
		'grass' | 'sand' | 'rock' | 'pitch' | 'manicuredGrass' | 'helipad' | 'forest' | 'garden' | 'construction' |
		'buildingConstruction' | 'shrubbery' | 'roadwayArea' |
		/** As the map has it, and the ground made from it: mapmoor's `layQuays` */
		'harbour' | 'quay' |
		/** Ground the map says nothing about, by its neighbours: `judgedLines.ts` */
		'ground' |
		/** A wall against the sea, kept apart from the ground: `VectorFeatureCollection.seaBarriers` */
		'seaBarrier';
	barrierKind?: SeaBarrierKind;
	material?: string;
	judged?: {rule: string; type: string; confidence: number; width?: number; waterDepth?: number; material?: string; partOf?: 'quay'; isAsMapped?: boolean};
	/** Meters, of a sea barrier */
	width?: number;
	/** Water with boats, or land: a port, a breakwater */
	harbourKind?: 'basin' | 'land';
	/** Which land of a harbour it is. Tiles cut before #1018 do not say */
	harbourType?: 'port' | 'quay' | 'breakwater';
	/** Ground that is not concrete but has the edge of a quay: a breakwater keeps its wall */
	quayEdge?: boolean;
	intersectionMaterial?: 'asphalt' | 'concrete' | 'cobblestone';
	/** The surface tag as the map has it, see `groundMaterials.ts` */
	surface?: string;
	pitchType?: 'generic' | 'football' | 'basketball' | 'tennis';
	treeType?: TreeType;
	/** A forest that is not in OpenStreetMap but in a map of land cover (mapmoor#121) */
	isFilled?: boolean;
	buildingLevels?: number;
	buildingHeight?: number;
	buildingMinHeight?: number;
	buildingRoofHeight?: number;
	buildingRoofType?: 'flat' | 'hipped' | 'gabled' | 'gambrel' | 'pyramidal' | 'onion' | 'dome' | 'round' |
		'skillion' | 'mansard' | 'quadrupleSaltbox' | 'saltbox';
	buildingRoofOrientation?: 'along' | 'across';
	buildingRoofDirection?: number;
	buildingRoofAngle?: number;
	/** The value of the building tag */
	buildingKind?: string;
	buildingFacadeMaterial?: 'plaster' | 'brick' | 'wood' | 'glass' | 'cementBlock' | 'tile' | 'pebble' | 'stone';
	buildingFacadeColor?: number;
	/** Houses cut from one outline share this seed, so one continuous wall keeps one facade (#339) */
	buildingFacadeSeed?: number;
	buildingRoofMaterial?: 'default' | 'tiles' | 'metal' | 'concrete' | 'thatch' | 'eternit' | 'grass' | 'glass' |
		'tar';
	buildingRoofColor?: number;
	buildingWindows?: boolean;
	buildingFoundation?: boolean;
	/** `building=roof`: no walls, only the roof on posts */
	buildingRoofOnly?: boolean;
	ombb?: OMBBResult;
	poi?: Vec3;
}

export type VectorDescriptor = VectorNodeDescriptor | VectorAreaDescriptor | VectorPolylineDescriptor;