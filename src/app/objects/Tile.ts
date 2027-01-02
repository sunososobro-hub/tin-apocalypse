import type {EarthworksBuffers} from "../../../mapmoor/earthworks";
import type {TileFittings} from "~/lib/tile-processing/tile3d/fittings";
import Object3D from "~/lib/core/Object3D";
import MathUtils from "~/lib/math/MathUtils";
import Camera from "~/lib/core/Camera";
import Vec2 from "~/lib/math/Vec2";
import TileExtrudedMesh from "./TileExtrudedMesh";
import TileProjectedMesh from "./TileProjectedMesh";
import Tile3DBuffers, {Tile3DBuffersExtruded} from "~/lib/tile-processing/tile3d/buffers/Tile3DBuffers";
import TileHuggingMesh from "~/app/objects/TileHuggingMesh";
import AABB3D from "~/lib/math/AABB3D";
import {
	InstanceStructureSchemas,
	Tile3DInstanceLODConfig,
	Tile3DInstanceType
} from "~/lib/tile-processing/tile3d/features/Tile3DInstance";
import InstancedObject from "~/app/objects/InstancedObject";
import EventEmitter from "~/app/EventEmitter";
import {OpenedBuilding, Vertex} from "~/app/world/interiors/openBuilding";

export type InstanceBufferInterleaved = Float32Array;

export type TileInstanceBuffers = Map<Tile3DInstanceType, {
	rawLOD0: InstanceBufferInterleaved;
	rawLOD1: InstanceBufferInterleaved;
	transformedLOD0: InstanceBufferInterleaved;
	transformedLOD1: InstanceBufferInterleaved;
	transformOriginLOD0: Vec2;
	transformOriginLOD1: Vec2;
	boundingBoxLOD0: AABB3D;
	boundingBoxLOD1: AABB3D;
}>;

type PackedVertices = Pick<
	Tile3DBuffersExtruded, 'positionBuffer' | 'uvBuffer' | 'normalBuffer' | 'colorBuffer' | 'textureIdBuffer' | 'localIdBuffer'
> & {min: number[]; max: number[]};

const packedVertices: WeakMap<Vertex[], PackedVertices> = new WeakMap();

/** One building as buffers. Kept as long as the building */
function packVertices(vertices: Vertex[]): PackedVertices {
	const known = packedVertices.get(vertices);

	if (known) {
		return known;
	}

	const count = vertices.length;
	const packed: PackedVertices = {
		positionBuffer: new Float32Array(count * 3), uvBuffer: new Float32Array(count * 2), normalBuffer: new Float32Array(count * 3),
		colorBuffer: new Uint8Array(count * 3), textureIdBuffer: new Uint8Array(count), localIdBuffer: new Uint32Array(count),
		min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]
	};

	vertices.forEach(({position, uv, normal, color, textureId, localId}, i) => {
		for (let k = 0; k < 3; k++) {
			packed.positionBuffer[i * 3 + k] = position[k];
			packed.normalBuffer[i * 3 + k] = normal[k];
			packed.colorBuffer[i * 3 + k] = color[k];
			packed.min[k] = Math.min(packed.min[k], position[k]);
			packed.max[k] = Math.max(packed.max[k], position[k]);
		}

		packed.uvBuffer[i * 2] = uv[0];
		packed.uvBuffer[i * 2 + 1] = uv[1];
		packed.textureIdBuffer[i] = textureId;
		packed.localIdBuffer[i] = localId;
	});
	packedVertices.set(vertices, packed);

	return packed;
}

/** One mesh of all these buildings. Null without any */
function joinInteriors(parts: Vertex[][]): TileExtrudedMesh | null {
	const count = parts.reduce((sum, vertices) => sum + vertices.length, 0);

	if (count === 0) {
		return null;
	}

	// Again for every house that opens while one walks (#617): each is only read once (#711)
	const packed = parts.filter(vertices => vertices.length > 0).map(packVertices);
	const join = <T extends Float32Array | Uint8Array | Uint32Array>(all: T, pick: (part: PackedVertices) => T): T => {
		let at = 0;

		for (const part of packed) {
			all.set(pick(part), at);
			at += pick(part).length;
		}

		return all;
	};

	return new TileExtrudedMesh({
		positionBuffer: join(new Float32Array(count * 3), part => part.positionBuffer),
		uvBuffer: join(new Float32Array(count * 2), part => part.uvBuffer),
		normalBuffer: join(new Float32Array(count * 3), part => part.normalBuffer),
		colorBuffer: join(new Uint8Array(count * 3), part => part.colorBuffer),
		textureIdBuffer: join(new Uint8Array(count), part => part.textureIdBuffer),
		localIdBuffer: join(new Uint32Array(count), part => part.localIdBuffer),
		idBuffer: new Uint32Array(0),
		flagBuffer: new Uint8Array(0),
		floorBuffer: new Float32Array(0),
		offsetBuffer: new Uint32Array(0),
		boundingBox: {
			minX: Math.min(...packed.map(({min}) => min[0])),
			minY: Math.min(...packed.map(({min}) => min[1])),
			minZ: Math.min(...packed.map(({min}) => min[2])),
			maxX: Math.max(...packed.map(({max}) => max[0])),
			maxY: Math.max(...packed.map(({max}) => max[1])),
			maxZ: Math.max(...packed.map(({max}) => max[2]))
		}
	});
}

export default class Tile extends Object3D {
	private static counter = 0;

	public readonly x: number;
	public readonly y: number;
	public readonly localId: number;

	public readonly emitter: EventEmitter<{
		delete: () => void;
	}> = new EventEmitter();

	public readonly buildingLocalToPackedMap: Map<number, number> = new Map();
	public readonly buildingPackedToLocalMap: Map<number, number> = new Map();
	public readonly buildingOffsetMap: Map<number, [number, number]> = new Map();
	/** Buildings whose use says nobody lives there */
	public readonly nonHomes: Set<number> = new Set();
	/** Where cars drive, see `unpackRoads` */
	public roads: Float32Array = null;
	/** The lanes on them, see `carLanes.ts`; null without any */
	public lanes: Float32Array = null;
	/** The bays of its parking lots, see `parking.ts`; null without any */
	public parking: Float32Array = null;
	/** How roads change the land here, null where they do not */
	public earthworks: EarthworksBuffers = null;
	/** Where the wood stands, see `forestRoom.ts`; null without one */
	public forestRoom: Uint8Array = null;
	/** What kind of wood it is, see mapmoor's `readForestType`; null where nobody says */
	public forestTypes: Uint8Array = null;
	/** Where a ditch opens the land, see `tile3d/trenches.ts`; null without any */
	public trenches: Float32Array = null;
	/** How deep, for each triangle of it. Meters */
	public trenchDepths: Float32Array = null;
	/** Where water is seen, see mapmoor's `getWaterMap`; null without any */
	public water: Uint8Array = null;
	/** Which of it is the sea, see `lib/scenery/sea.ts` */
	public sea: Uint8Array = null;
	/** The walls against the sea that nobody gets through (`solidWalls.ts`) */
	public seaWalls: Float32Array = null;
	public ledges: Float32Array = null;
	/** Where one stands on the outdoor stairs (mapmoor's `createStairs`); null without any */
	public stairs: Float32Array = null;
	/** See mapmoor's bridges.d.ts */
	public bridges: Float32Array = null;
	/** See mapmoor's motorways.d.ts; null or empty without a freeway */
	public motorways: Float32Array = null;
	/** What hangs on the plain blocks, see `tile3d/fittings.ts`; null where nothing does, and until it is worked out */
	public fittings: TileFittings = null;
	public readonly buildingVisibilityMap: Map<number, boolean> = new Map();

	public inFrustum: boolean = true;
	public distanceToCamera: number = null;
	public disposed = false;
	public readonly instanceBuffers: TileInstanceBuffers = new Map();

	public extrudedMesh: TileExtrudedMesh;
	public projectedMesh: TileProjectedMesh;
	public huggingMesh: TileHuggingMesh;
	/** Triangles over the built-up land, two numbers a corner, in tiles */
	public builtUpLand: Float32Array;
	/** The buildings around the walking person, hollow. Drawn instead of their solid selves */
	public interiorMesh: TileExtrudedMesh;
	public readonly interiors: OpenedBuilding[] = [];
	private readonly openedBuildings: Set<number> = new Set();
	private isChangingInteriors: boolean = false;
	private preparedInteriors: {parts: Vertex[][]; mesh: TileExtrudedMesh} | null = null;
	/** What is left of the buildings that have a shop in them (#243), three vertices per triangle. Drawn with the interiors */
	public readonly cutBuildings: Map<number, Vertex[]> = new Map();
	/** The shops, for walking into them: nine numbers per triangle, in tile coordinates */
	public readonly shopTriangles: Float32Array[] = [];
	/** The pavements the shops stand on, seen from above, and how high they are */
	public readonly shopFloors: {floor: number[][][]; floorHeight: number}[] = [];

	public readonly usedHeightTiles: Vec2[] = [];

	public constructor(x: number, y: number) {
		super();

		this.x = x;
		this.y = y;

		this.localId = Tile.counter++;

		if (Tile.counter > 65535) {
			Tile.counter = 0;
		}

		this.updatePosition();
	}

	private updatePosition(): void {
		const positionInMeters = MathUtils.tile2meters(this.x, this.y + 1);

		this.position.set(positionInMeters.x, 0, positionInMeters.y);
		this.updateMatrix();
	}

	public load(buffers: Tile3DBuffers, instancedObjects: Map<string, InstancedObject>): void {
		this.updateExtrudedGeometryOffsets(buffers.extruded);
		this.roads = buffers.roads;
		this.lanes = buffers.lanes ?? null;
		this.parking = buffers.parking ?? null;
		this.earthworks = buffers.earthworks;
		this.forestRoom = buffers.forestRoom;
		this.forestTypes = buffers.forestTypes ?? null;
		this.trenches = buffers.trenches;
		this.trenchDepths = buffers.trenchDepths ?? null;
		this.water = buffers.water;
		this.sea = buffers.sea ?? null;
		this.seaWalls = buffers.seaWalls ?? null;
		this.ledges = buffers.ledges ?? null;
		this.stairs = buffers.stairs ?? null;
		this.bridges = buffers.bridges;
		this.motorways = buffers.motorways ?? null;
		buffers.fittings?.then(fittings => this.fittings = fittings);

		this.extrudedMesh = new TileExtrudedMesh(buffers.extruded);
		this.projectedMesh = new TileProjectedMesh(buffers.projected);
		this.huggingMesh = new TileHuggingMesh(buffers.hugging);
		this.builtUpLand = buffers.terrainMask.positionBuffer;

		this.add(this.extrudedMesh, this.projectedMesh, this.huggingMesh);

		for (const [key, instanceBuffers] of Object.entries(buffers.instances)) {
			const LOD0 = instanceBuffers.interleavedBufferLOD0;
			const LOD1 = instanceBuffers.interleavedBufferLOD1;

			this.instanceBuffers.set(key as Tile3DInstanceType, {
				rawLOD0: LOD0,
				rawLOD1: LOD1,
				transformedLOD0: new Float32Array(LOD0),
				transformedLOD1: new Float32Array(LOD1),
				transformOriginLOD0: new Vec2(NaN, NaN),
				transformOriginLOD1: new Vec2(NaN, NaN),
				boundingBoxLOD0: instancedObjects.get(key).getInstancesAABB(LOD0),
				boundingBoxLOD1: instancedObjects.get(key).getInstancesAABB(LOD1)
			});
		}
	}

	/** Takes one thing away, or puts it back: 0 is not seen and not bumped into. `at` is where it starts in the buffer */
	public setInstanceScale(instanceName: Tile3DInstanceType, at: number, scale: number): void {
		const buffers = this.instanceBuffers.get(instanceName);
		buffers.rawLOD0[at + 3] = scale;
		// copied when the tile was loaded: only the place is worked out anew
		buffers.transformedLOD0[at + 3] = scale;
	}

	public getInstancesBoundingBox(instanceName: Tile3DInstanceType, lod: number): AABB3D {
		const buffers = this.instanceBuffers.get(instanceName);

		if (!buffers) {
			return null;
		}

		const lodKey = lod === 0 ? 'LOD0' : 'LOD1';

		return buffers[`boundingBox${lodKey}`];
	}

	public getInstanceBufferWithTransform(instanceName: Tile3DInstanceType, lod: number, origin: Vec2): InstanceBufferInterleaved {
		const buffers = this.instanceBuffers.get(instanceName);

		if (!buffers) {
			return null;
		}

		const lodKey = lod === 0 ? 'LOD0' : 'LOD1';
		const transformed = buffers[`transformed${lodKey}`];
		const transformOrigin = buffers[`transformOrigin${lodKey}`];

		if (transformOrigin.equals(origin)) {
			return transformed;
		}

		const raw = buffers[`raw${lodKey}`];
		const config = Tile3DInstanceLODConfig[instanceName];
		const structure = InstanceStructureSchemas[config.structure];

		for (let i = 0; i < raw.length; i += structure.componentsPerInstance) {
			transformed[i] = raw[i] - origin.x + this.position.x;
			transformed[i + 2] = raw[i + 2] - origin.y + this.position.z;
		}

		transformOrigin.x = origin.x;
		transformOrigin.y = origin.y;

		return transformed;
	}

	public updateDistanceToCamera(camera: Camera): void {
		const worldPosition = MathUtils.tile2meters(this.x + 0.5, this.y + 0.5);
		this.distanceToCamera = Math.sqrt((worldPosition.x - camera.position.x) ** 2 + (worldPosition.y - camera.position.z) ** 2);
	}

	private updateExtrudedGeometryOffsets(extrudedBuffers: Tile3DBuffersExtruded): void {
		const ids = extrudedBuffers.idBuffer;
		const offsets = extrudedBuffers.offsetBuffer;
		const vertexCount = extrudedBuffers.positionBuffer.length / 3;

		for (let i = 0; i < ids.length; i += 2) {
			const packedId = Tile.getPackedId(ids[i], ids[i + 1]);

			const offset = offsets[i / 2];
			const nextOffset = offsets[i / 2 + 1] || vertexCount;
			this.buildingLocalToPackedMap.set(i / 2, packedId);
			this.buildingPackedToLocalMap.set(packedId, i / 2);
			this.buildingOffsetMap.set(packedId, [offset, nextOffset - offset]);
			this.buildingVisibilityMap.set(packedId, true);

			// nobody lives there, see worker/gameHooks.ts
			if (extrudedBuffers.flagBuffer[i / 2]) {
				this.nonHomes.add(packedId);
			}
		}
	}

	/** Ahead of `addInterior`, in frames before that one: the new mesh of all that is open here, ready to be put in */
	public *prepareInterior({vertices}: OpenedBuilding): Generator<void> {
		packVertices(vertices);
		yield;

		const parts = [...this.interiors.map(i => i.vertices), vertices, ...this.cutBuildings.values()];

		this.preparedInteriors = {parts, mesh: joinInteriors(parts)};
		yield;
	}

	/** Swaps one solid building for its hollow self */
	public addInterior(packedId: number, interior: OpenedBuilding): void {
		this.hideBuilding(packedId);
		this.openedBuildings.add(packedId);
		this.interiors.push(interior);
		this.updateInteriorMesh();
	}

	/** Takes hollow buildings away that are cut now, and townhouses made of parts (told by a key instead of an id) */
	public removeInteriors(gone: Map<OpenedBuilding, number | string>): void {
		const left = this.interiors.filter(interior => !gone.has(interior));

		if (left.length === this.interiors.length) {
			return;
		}

		for (const id of gone.values()) {
			if (typeof id === 'number' && this.openedBuildings.delete(id) && !this.cutBuildings.has(id)) {
				this.showBuilding(id);
			}
		}

		this.interiors.splice(0, Infinity, ...left);
		this.updateInteriorMesh();
	}

	/** Swaps solid buildings for what is left of them. Take away their interiors after that */
	public cut(buildings: Map<number, Vertex[]>): void {
		for (const [id, vertices] of buildings) {
			if (this.isBuildingVisible(id)) {
				this.hideBuilding(id);
			}

			this.cutBuildings.set(id, vertices);
		}

		this.updateInteriorMesh();
	}

	/** Another tile draws them now */
	public forgetCuts(ids: Iterable<number>): void {
		let isChanged = false;

		for (const id of ids) {
			isChanged = this.cutBuildings.delete(id) || isChanged;
		}

		if (isChanged) {
			this.updateInteriorMesh();
		}
	}

	/** Takes away the street things and townhouses of these kinds for which it says yes */
	public removeInstances(gone: Map<Tile3DInstanceType, (x: number, z: number) => boolean>): void {
		for (const [type, isGone] of gone) {
			const buffers = this.instanceBuffers.get(type);
			const {structure} = Tile3DInstanceLODConfig[type];
			const size = InstanceStructureSchemas[structure].componentsPerInstance;

			for (const lod of ['LOD0', 'LOD1'] as const) {
				const raw = buffers[`raw${lod}`];
				const kept: number[] = [];

				for (let i = 0; i < raw.length; i += size) {
					if (!isGone(raw[i], raw[i + 2])) {
						kept.push(i);
					}
				}

				if (kept.length * size === raw.length) {
					continue;
				}

				const left = new Float32Array(kept.length * size);

				kept.forEach((from, i) => left.set(raw.subarray(from, from + size), i * size));
				buffers[`raw${lod}`] = left;
				buffers[`transformed${lod}`] = left.slice();
				buffers[`transformOrigin${lod}`] = new Vec2(NaN, NaN);
			}
		}
	}

	/** Several changes to the interiors and cuts, with one new mesh at the end instead of one for each */
	public changeInteriors(change: () => void): void {
		this.isChangingInteriors = true;

		try {
			change();
		} finally {
			this.isChangingInteriors = false;
			this.updateInteriorMesh();
		}
	}

	private updateInteriorMesh(): void {
		if (this.isChangingInteriors) {
			return;
		}

		const parts = [...this.interiors.map(i => i.vertices), ...this.cutBuildings.values()];
		const prepared = this.preparedInteriors;

		this.preparedInteriors = null;

		if (this.interiorMesh) {
			this.remove(this.interiorMesh);
			this.interiorMesh = null;
		}

		// something else may have changed since it was prepared
		const isPrepared = prepared?.parts.length === parts.length && prepared.parts.every((part, i) => part === parts[i]);

		this.interiorMesh = isPrepared ? prepared.mesh : joinInteriors(parts);

		if (!this.interiorMesh) {
			return;
		}

		this.add(this.interiorMesh);
		this.interiorMesh.updateMatrix();
		this.interiorMesh.updateMatrixWorld();
	}

	public hideBuilding(id: number): void {
		const [start, size] = this.buildingOffsetMap.get(id);

		this.extrudedMesh.addDisplayBufferPatch({start, size, value: 255});
		this.buildingVisibilityMap.set(id, false);
	}

	public showBuilding(id: number): void  {
		const [start, size] = this.buildingOffsetMap.get(id);

		this.extrudedMesh.addDisplayBufferPatch({start, size, value: 0});
		this.buildingVisibilityMap.set(id, true);
	}

	public isBuildingVisible(id: number): boolean {
		return this.buildingVisibilityMap.get(id);
	}

	/** Not left to another tile: solid, opened or cut */
	public isDrawnHere(id: number): boolean {
		return this.isBuildingVisible(id) || this.openedBuildings.has(id) || this.cutBuildings.has(id);
	}

	public dispose(): void  {
		this.disposed = true;

		this.extrudedMesh = null;
		this.interiorMesh = null;
		this.projectedMesh = null;
		this.huggingMesh = null;

		if (this.parent) {
			this.parent.remove(this);
		}

		this.emitter.emit('delete');
	}

	/** From the two numbers a building has in `idBuffer` */
	public static getPackedId(low: number, high: number): number {
		return Tile.packFeatureId(MathUtils.shiftLeft(high & 0x7FFFF, 32) + low, high >> 19);
	}

	public static packFeatureId(id: number, type: number): number {
		return MathUtils.shiftLeft(type, 51) + id;
	}

	public static unpackFeatureId(packedId: number): [number, number] {
		const type = MathUtils.shiftRight(packedId, 51);
		let id = packedId;

		if (id >= 2 ** 52) {
			id -= 2 ** 52;
		}
		if (id >= 2 ** 51) {
			id -= 2 ** 51;
		}

		return [type, id];
	}
}
