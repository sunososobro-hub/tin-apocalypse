import * as TSL from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
	attribute, cameraPosition, cameraViewMatrix, cos, dFdx, dFdy, Discard, float, floor, Fn, fract, fwidth, If, int, ivec2, mat3, materialRoughness, max,
	mix, mod, modelWorldMatrix, normalMap, positionGeometry, positionView, positionWorld, property, renderGroup, screenCoordinate, select, sin, smoothstep,
	sqrt, step, texture, textureLoad,
	uniform, uniformArray, uv, varying, varyingProperty, vec2, vec3, vec4, normalWorld
} from 'three/tsl';
import Config from "~/app/Config";
import GroundHeights from "~/app/three/GroundHeights";
import BuiltUpLand from "~/app/three/BuiltUpLand";
import PictureArray from "~/app/three/PictureArray";
import {getNearTable, NearFrom, NearFull} from "~/app/three/nearFacades";
import {ExtrudedTextures, ProjectedTextures} from "~/lib/tile-processing/tile3d/textures";
import {SeaLevelFlag, StripeMark} from "~/lib/tile-processing/tile3d/shoreNumbers";
import {FringeFlag} from "~/app/three/projectedRuns";
import {FineRings, RingCells} from "~/app/three/ringGrid";
import {Nobody} from "~/app/three/vertexPacking";
import {
	GroundPlace, getGroundPlace, groundHash, groundNoise, groundTexture, groundYard, paintLine, toLinear
} from "~/app/three/groundNodes";
import {groundGrime, wallGrime} from "~/app/three/grime";
import {getBankGround} from './bankGround';
import {getGlassLight, getGlassShare} from "~/app/three/houseGlass";
import {createWindowPanes} from "~/app/three/windowPanes";
import {isLeafSeen} from './sightClear';
import {GroundMarks, layOnSnow, SnowedGround} from './snow';
import {getRock} from './rock';
import type SnowCover from './SnowCover';
import {getSteepGround, isTooSteepToPave} from './steepGround';
import {getIslandGround} from './islandGround';
import {getSeaSurface, getStream, getWaterSurface} from "~/app/three/waterSurface";
import {getSeaRoom, getWaveDepth, WavesFrom} from "~/app/three/seaDepth";
import {canSurf, getSurfRoomBelow, getSurfShare, getSurfWater} from "~/app/three/surfPlace";
import {getWaterBank} from "~/app/three/waterBank";
import {getFarSea} from "~/app/three/farSea";
import {paintSideWall} from './wallWear';
import {ColorTurn, ManyColored, ShutterColors} from "~/lib/tile-processing/tile3d/wallShutters";
import {CloseGround, ClosePicture, getCloseGround, getCloseLand, hasCloseRoad} from './closeGround';
import {getHarbourFloor, getHarbourPlace, getHarbourWall} from './harbourConcrete';
import {getRoadWear, RoadAmount, RoadWear, TarColor} from './roadWear';
import {ForestLand, getForestLand, getHold, guessWood, toRoom} from "~/app/three/forestLand";
import {Tuning} from "~/lib/game/tuning";
import {MaterialScale} from "~/app/three/materialScale";
import {ownPicture, ownPictureSize} from "~/app/three/ownPicture";
import type {SkyUniforms} from "~/app/three/parts";
import {isDebugMode} from "~/app/debug";
import {lightById, lightTerrain} from "~/app/three/materialPick";
import {YardJoints} from "~/app/three/grassLand";
import {ConcreteTint, YardPaving} from "~/app/three/yardColour";
import {createLandOpening, isLandOpen, LandOpening} from "~/app/three/landOpening";
import {getTrenchConcrete} from "~/app/three/waterBank";
import type GroundTones from "~/app/three/GroundTones";
import {TrenchFlag, TrenchMark} from "~/lib/tile-processing/tile3d/trenches";

/** Meters that one picture of concrete is wide in a ditch; its V counts in them */
const TrenchPicture = 4;

/** The patterns on the ground start again every so many meters */
export const PatternSize = Config.TileSize * Config.TerrainDetailUVScale;

/** Size of the pictures in the fringe of an area, which has no UV for them. Meters */
const FringeMeters = 20;

/** Of paving and loose stones close by, where the picture that says it is not read: it is nearly the same all over, 0.79 to 0.9 */
const CloseRoughness = 0.85;
/** Steeper than this nothing is parked. Rise per meter */
const MaxLean = 0.5;
/** The picture of a road is so many lanes wide, mapmoor's getRoadUV counts with the same */
const LanesAcross = 8;
const LaneMeters = 3;
const RoadPicture = LanesAcross * LaneMeters;
/** Above the first of these noise begins to crack the asphalt of a yard, above the second it is all cracked: some 15% of it */
const YardTired = [0.6, 0.74];

/** Radians between those flat plants that look farthest to the left of the camera and to the right */
const CardTurn = 1.2;
/** Meters, more than the crown of a flat plant is deep */
const ShadowBehind = 3;

/** How far the side of the house next door may stick into a room, in map units */
const NextDoorReach = 0.36;

/** What changes from frame to frame. Places are in meters from the pivot, see ThreeRenderSystem */
export interface ViewUniforms {
	camera: any;
	/** From the pivot to where the patterns on the ground start */
	patternOffset: any;
	/** The same for the concrete of harbours, close to 0: see `toHarbourPattern` */
	harbourOffset: any;
	/** North-west corner of the map of tiles in `BuiltUpLand` */
	mapCorner: any;
	time: any;
	windowLight: any;
	windowGlow: any;
	windowLit: any;
	glassGlow: any;
	wallNight: any;
	/** Rain on the streets, 0..1: `weather.roads` (#1298) */
	wetness: any;
	/** Points to the sun */
	sun: any;
	/** How much of it gets to the ground, 0..1 */
	sunlit: any;
	ringOrigins: any;
	/** Where the land is open above a ditch (#1156) */
	opening: LandOpening;
	/** The townhouse that the camera is in, so that the walls next door do not stick into it. See `getNextDoor` */
	room: {
		/** x, z of the middle of the front, then the way it faces */
		place: any;
		/** Half its width between the walls, 0 for none; how deep it is; where the ground floor and the floors above start behind the front */
		size: any;
		/** Its lowest and its highest point, and where the ground floor ends */
		height: any;
	};
}

export function createViewUniforms(ringCount: number): ViewUniforms {
	return {
		// Shared by all that is drawn in one go: written once, and not again for every mesh
		camera: uniform(new THREE.Vector2()).setGroup(renderGroup),
		patternOffset: uniform(new THREE.Vector2()).setGroup(renderGroup),
		harbourOffset: uniform(new THREE.Vector2()).setGroup(renderGroup),
		mapCorner: uniform(new THREE.Vector2()).setGroup(renderGroup),
		time: uniform(0).setGroup(renderGroup),
		windowLight: uniform(0).setGroup(renderGroup),
		windowGlow: uniform(Tuning.light.windowGlow).setGroup(renderGroup),
		windowLit: uniform(Tuning.light.windowLit).setGroup(renderGroup),
		glassGlow: uniform(Tuning.light.glassGlow).setGroup(renderGroup),
		wallNight: uniform(Tuning.light.wallNight).setGroup(renderGroup),
		wetness: uniform(0).setGroup(renderGroup),
		sun: uniform(new THREE.Vector3(0, 1, 0)).setGroup(renderGroup),
		sunlit: uniform(0).setGroup(renderGroup),
		ringOrigins: uniformArray(Array.from({length: ringCount}, () => new THREE.Vector2()), 'vec2').setGroup(renderGroup),
		opening: createLandOpening(),
		room: {
			place: uniform(new THREE.Vector4()).setGroup(renderGroup), size: uniform(new THREE.Vector4()).setGroup(renderGroup),
			height: uniform(new THREE.Vector3()).setGroup(renderGroup)
		}
	};
}

/** See `readLanes` */
interface RoadLanes {
	forward: any;
	backward: any;
	across: any;
	edge: any;
	road: any;
	isDivided: any;
	amount: RoadAmount;
	seed: any;
	busy: any;
}

interface NearRoad extends CloseGround {
	lanes: RoadLanes;
	wear: RoadWear;
}

interface Surface {
	/** sRGB */
	color: any;
	roughness: any;
	/** Points up the slope, in the world */
	normal: any;
	glow?: any;
	/** Light it throws back by itself, linear: the sky in water */
	light?: any;
	/** Lies over it, already in linear color */
	forest?: ForestLand;
	/** Less than 1 only where what lies below is seen */
	opacity?: any;
}

/** What `surf.ts` knows of its water */
export interface SurfWater {
	/** From where it lies still */
	offset: any;
	/** Of partmoor's `createSurf` */
	waves: any;
	/** Elsewhere the sea of the tiles is drawn */
	isSeen: any;
	/** 0 to 1: how much of it is the surf's, which one sees the sand through */
	share: any;
	/** 0 to 1: it ends softly on the sand */
	edge: any;
	/** Meters to the land */
	shore: any;
}

/** Meters of the picture of sand, as on the beaches of the map (`groundMaterials.ts`) */
const SandPicture = 12;
/** And its average */
const SandColor = [0.643, 0.557, 0.42];
/** That of soil in LandPictures, with its normals after it: meters, and how light it is on average */
const Soil = {layer: 2, size: 1.7, light: 0.34};

const Green = [
	ProjectedTextures.Grass, ProjectedTextures.Garden, ProjectedTextures.ManicuredGrass, ProjectedTextures.Soil, ProjectedTextures.ForestFloor
];
/** What grows, or the earth for it */
const isGreen = (id: any): any => Green.map(green => id.equal(green)).reduce((any, one) => any.or(one));

/** White, red and yellow paint */
const isPaint = (id: any): any => id.greaterThan(ProjectedTextures.RoadPaint - 0.5).and(id.lessThan(ProjectedTextures.YellowPaint + 0.5));
/** The old concrete of `harbourConcrete.ts` */
const isHarbour = (id: any): any => id.greaterThan(ProjectedTextures.QuayConcrete - 0.5).and(id.lessThan(ProjectedTextures.SeaWall + 0.5));

/**
 * Meters along such a wall and down from its upper edge, see `hangWalls`. The U of a sea wall goes on from corner to corner; that of a quay starts
 * again with every picture, so there it is the place on the map
 */
const getWallPlace = (at: any, id: any, normal: any): any => select(
	id.equal(ProjectedTextures.SeaWall), uv().mul(vec2(4.5, 3)), vec2(at.dot(vec2(normal.z.negate(), normal.x)), uv().y.mul(4))
);

/** One function gives all of a surface, so that nothing is sampled twice */
function setSurface(material: any, getSurface: () => Surface, scale: {roughness: any}, mirrors: boolean = false): void {
	const roughness = property('float');
	const normal = property('vec3');
	const light = property('vec3');

	material.colorNode = Fn(() => {
		const surface = getSurface();

		if (mirrors) {
			light.assign(surface.light ?? vec3(0));
		}

		roughness.assign(surface.roughness.mul(scale.roughness).min(1));
		normal.assign(surface.normal);

		if (surface.forest) {
			const {color, amount, normal: forestNormal} = surface.forest;

			normal.assign(mix(normal, forestNormal, amount).normalize());

			return vec4(mix(toLinear(surface.color), color, amount), 1);
		}

		return vec4(toLinear(surface.color), surface.opacity ?? 1);
	})();
	if (mirrors) {
		material.emissiveNode = light;
	}

	material.roughnessNode = roughness;
	material.metalnessNode = float(0);
	material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz.normalize();
}

/** The normal of a picture that lies on the ground, turned with the slope */
const tilt = (ground: any, picture: any): any =>
	vec3(ground.x.add(picture.x), ground.y, ground.z.add(picture.y)).normalize();

const tableNode = (table: number[][]): any =>
	uniformArray(table.map(row => new THREE.Vector4(row[0], row[1] ?? 0, row[2] ?? 0, row[3] ?? 0)), 'vec4');

/** Height and slope of the ground */
export class GroundShape {
	private readonly cells: any;

	public constructor(private readonly heights: GroundHeights, private readonly view: ViewUniforms) {
		this.cells = uniformArray(heights.cellSizes, 'float');
	}

	/** x, z in meters from the pivot, then the height */
	public getCorner(corner: any, ring: any): {xz: any; shape: any; morph: any} {
		const cell = this.cells.element(ring);
		const xz = this.view.ringOrigins.element(ring).add(vec2(corner).mul(cell)).toVar();
		const texel = textureLoad(this.heights.texture, corner).depth(ring).toVar();
		// Towards the edge a ring takes the shape of the next one, so there is no step between them
		const away = xz.sub(this.view.camera).abs();
		const part = max(away.x, away.y).div(cell.mul(RingCells / 2)).mul(2).sub(1);
		const morph = smoothstep(0, 1, part.sub(0.1).mul(1.25)).toVar();

		return {xz, shape: vec3(mix(texel.x, texel.y, morph), texel.zw).toVar(), morph};
	}

	/** The ground itself: beside the wall of a quay its corners are drawn up to it, see `fillWalls` */
	public getGroundCorner(corner: any, ring: any): {xz: any; shape: any} {
		const {xz, shape, morph} = this.getCorner(corner, ring);

		If(ring.lessThan(FineRings), () => {
			const wall = textureLoad(this.heights.texture, corner).depth(ring.add(this.heights.origins.length)).toVar();

			xz.addAssign(wall.xy);
			shape.x.addAssign(mix(wall.z, wall.w, morph));
		});

		return {xz, shape};
	}

	/** How much lower the ground below the sea has to be, or it shows in the troughs of the waves (#1293) */
	public getSeaRoom(xz: any, ring: any): any {
		return getSeaRoom(xz, this.view.camera, this.cells.element(ring));
	}

	/** The sea has a height of its own near the camera; far away, where the ground is not made for it, it lies on that */
	public getSeaHeight(level: any, xz: any, ground: any): any {
		const away = xz.sub(this.view.camera).abs();
		const part = max(away.x, away.y).div(this.cells.element(FineRings - 1).mul(RingCells / 2)).mul(2).sub(1);

		return mix(level, ground, smoothstep(0, 1, part.sub(0.1).mul(1.25)));
	}

	/** Height and slope between the corners, on the very triangles the ground is drawn with */
	public getAt(xz: any, tileRing: any): any {
		const ring = int(tileRing).toVar();
		const getPlace = (index: any): any => xz.sub(this.view.ringOrigins.element(index)).div(this.cells.element(index));
		const isOutside = (at: any): any => at.x.lessThan(0).or(at.y.lessThan(0)).or(at.x.greaterThan(RingCells)).or(at.y.greaterThan(RingCells));
		const place = getPlace(ring).toVar();

		If(isOutside(place), () => {
			ring.addAssign(1);
			place.assign(getPlace(ring));
		}).ElseIf(ring.equal(FineRings), () => {
			for (let fine = FineRings - 1; fine >= 0; fine--) {
				const inFine = getPlace(int(fine)).toVar();

				If(isOutside(inFine).not(), () => {
					ring.assign(fine);
					place.assign(inFine);
				});
			}
		});

		const cell = floor(place).clamp(0, RingCells - 1).toVar();
		const local = place.sub(cell).toVar();
		const a = vec2(0).toVar();
		const b = vec2(1, 0).toVar();
		const c = vec2(0, 1).toVar();

		If(mod(cell.x.add(cell.y), 2).lessThan(0.5), () => {
			If(local.x.greaterThan(local.y), () => {
				a.assign(vec2(1, 0));
				b.assign(vec2(0, 0));
				c.assign(vec2(1, 1));
				local.x.assign(local.x.oneMinus());
			}).Else(() => {
				a.assign(vec2(0, 1));
				b.assign(vec2(1, 1));
				c.assign(vec2(0, 0));
				local.y.assign(local.y.oneMinus());
			});
		}).Else(() => {
			If(local.x.add(local.y).greaterThan(1), () => {
				a.assign(vec2(1, 1));
				b.assign(vec2(0, 1));
				c.assign(vec2(1, 0));
				local.assign(local.oneMinus());
			});
		});

		const shapeA = this.getCorner(ivec2(cell.add(a)), ring).shape;
		const shapeB = this.getCorner(ivec2(cell.add(b)), ring).shape;
		const shapeC = this.getCorner(ivec2(cell.add(c)), ring).shape;

		return shapeA.add(shapeB.sub(shapeA).mul(local.x)).add(shapeC.sub(shapeA).mul(local.y)).toVar();
	}
}

const slopeToNormal = (slope: any): any => vec3(slope.x.negate(), 1, slope.y.negate()).normalize();

/** Where the concrete lies in LandPictures (ThreeRenderSystem.ts): color and normal */
const ConcreteLayer = 0;
const ConcreteNormalLayer = 1;

export interface MapPictures {
	houses: PictureArray;
	nearHouses: PictureArray;
	ground: PictureArray;
	land: PictureArray;
	grass: PictureArray;
	trees: PictureArray;
	water: any;
}

/**
 * Which wall gets the dirt (#503, grime.ts): glass stays cleaner, roofs are left alone. Multiplies the colour.
 * The colour is still in sRGB there: a little goes a long way
 */
function getWallGrime(place: any, glass: any): any {
	const upright = smoothstep(0.7, 0.4, normalWorld.y.abs());

	return wallGrime(place, upright.mul(glass.mul(0.7).oneMinus()).mul(MaterialScale.house.grime));
}

export default class MapMaterials {
	public readonly terrain: any;
	public readonly house: any;
	public readonly townhouse: any;
	public readonly surface: any;
	public readonly road: any;
	public readonly water: any;
	public readonly paint: any;
	public readonly fence: any;
	public readonly tree: any;
	public readonly wire: any;
	/** For what lies or stands on the ground: height and slope at a place */
	public readonly shape: GroundShape;
	private readonly groundTable: any;

	public constructor(
		private readonly view: ViewUniforms,
		private readonly pictures: MapPictures,
		heights: GroundHeights,
		private readonly builtUp: BuiltUpLand,
		private readonly snow: SnowCover,
		private readonly tones: GroundTones,
		public readonly palette: any,
		/** Asked for when the shaders are built: the light is made after the materials */
		private readonly getSky: () => SkyUniforms
	) {
		this.shape = new GroundShape(heights, view);
		this.groundTable = tableNode(pictures.ground.table);
		this.terrain = this.createTerrain();
		this.house = this.createHouse();
		this.townhouse = this.createInstance(false, false, true);
		this.surface = this.createOnGround('surface');
		this.road = this.createOnGround('road');
		this.water = this.createOnGround('water');
		this.paint = this.createOnGround('paint');
		this.fence = this.createOnGround('fence');
		this.tree = this.createTree();
		this.wire = this.createWire();
	}

	/** The ripples all water reads */
	public get waterPicture(): any {
		return this.pictures.water;
	}

	/** Water of a shape of its own (`getStream`), which has the attributes `shore` and `flow` */
	public createStream(): any {
		const material = new THREE.MeshStandardNodeMaterial();

		setSurface(material, () => getStream(
			this.pictures.water, positionWorld.xz.add(this.view.patternOffset), this.view.time, MaterialScale.water.normal, this.getSky(),
			varying(attribute('shore', 'float')), varying(attribute('flow', 'vec2'))
		), MaterialScale.water, true);

		return material;
	}

	/** The sea that rises (`seaWaves.ts`). `at`: x, z of a corner where the water lies still, from the pivot */
	public createSea(at: any, waves: any, depth: any, shore: any): any {
		const material = new THREE.MeshStandardNodeMaterial({polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2});
		const vAt = varying(at);

		material.positionNode = vec3(at.x, 0, at.y).add(waves.offset);

		setSurface(material, () => {
			// nearer to the land, and far out, is the sea of the tiles
			Discard(depth(vAt).lessThanEqual(0));

			return getSeaSurface(
				this.pictures.water, vAt.add(this.view.patternOffset), this.view.time, MaterialScale.water.normal, this.getSky(), shore(vAt), waves
			);
		}, MaterialScale.water, true);

		return material;
	}

	/** The sea where it comes ashore (#1400, `surf.ts`), and all around it the same as `createSea` */
	public createSurf(at: any, {offset, waves, isSeen, share, edge, shore}: SurfWater): any {
		const material = new THREE.MeshStandardNodeMaterial({
			transparent: true, blending: THREE.CustomBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
		});
		const vAt = varying(at);

		material.positionNode = vec3(at.x, 0, at.y).add(offset);

		setSurface(material, () => {
			Discard(isSeen.not());

			const water = getSeaSurface(
				this.pictures.water, vAt.add(this.view.patternOffset), this.view.time, MaterialScale.water.normal, this.getSky(), shore, waves
			);

			return {...water, opacity: edge.mul(mix(1, water.opacity, share))};
		}, MaterialScale.water, true);

		return material;
	}

	/** Where the corners of the land are and nothing else, for its depth alone (`seenOnce.ts`) */
	public get landPosition(): any {
		return Fn(() => {
			const corner = positionGeometry.toVar();
			const {xz, shape} = this.shape.getGroundCorner(ivec2(corner.xz), int(corner.y));

			return vec3(xz.x, shape.x.sub(this.shape.getSeaRoom(xz, int(corner.y))), xz.y);
		})();
	}

	/**
	 * @param isOpen leaves out what lies above a ditch. Only used near one: what may be left out costs a phone more to draw
	 * @param marks only near snow or sand, see groundMarks.ts
	 */
	public createTerrain(isOpen: boolean = false, marks: GroundMarks = null): any {
		const {view, pictures: {land, grass, water}, builtUp} = this;
		const material = new THREE.MeshStandardNodeMaterial();
		const vSlope = varyingProperty('vec2', 'vSlope');
		const vPlace = varyingProperty('vec2', 'vPlace');
		const vHeight = varyingProperty('float', 'vHeight');
		const vSurf = varyingProperty('vec2', 'vSurf');
		// no snow lies on a shore, and with the pictures of both there are more than a shader may have (16)
		const getSnow = layOnSnow(material, this.snow, marks?.soak ? null : marks);

		material.positionNode = Fn(() => {
			const corner = positionGeometry.toVar();
			const {xz, shape} = this.shape.getGroundCorner(ivec2(corner.xz), int(corner.y));

			if (marks?.soak) {
				vSurf.assign(getSurfWater(xz).xy);
			}

			vSlope.assign(shape.yz);
			vPlace.assign(xz);
			vHeight.assign(shape.x);

			return vec3(xz.x, shape.x.sub(this.shape.getSeaRoom(xz, int(corner.y))), xz.y);
		})();


		setSurface(material, () => {
			if (isOpen) {
				Discard(isLandOpen(view.opening, vPlace));
			}

			const ground = getGroundPlace(vPlace.add(view.patternOffset).toVar());
			const {at} = ground;
			const tile = vec2(vPlace.y.sub(view.mapCorner.y), view.mapCorner.x.sub(vPlace.x)).div(Config.TileSize).toVar();
			const inMap = tile.x.greaterThanEqual(0).and(tile.y.greaterThanEqual(0))
				.and(tile.x.lessThan(Config.TerrainMaskResolution)).and(tile.y.lessThan(Config.TerrainMaskResolution));
			const slot = textureLoad(builtUp.map, ivec2(tile.clamp(0, Config.TerrainMaskResolution - 1))).x.mul(255).round();
			const inTile = fract(tile);
			const isLoaded = inMap.and(slot.lessThan(254)).toVar();
			const readLandUse = (place: any): any => texture(builtUp.texture, place.mul(builtUp.uvScale).add(builtUp.uvOffset))
				.depth(int(slot)).level(0).xy;
			const inPicture = vec2(inTile.x, inTile.y.oneMinus()).toVar();
			const landUse = readLandUse(inPicture).toVar();
			const room = select(isLoaded, toRoom(landUse.y), guessWood(vSlope, vHeight, at)).toVar();
			const usage = select(isLoaded, landUse.x, 0).toVar();
			/** From tile to tile little by little: one color for 600 m would show its corners from a mountain */
			const readNeedles = (byHeight: any): any => {
				const from = tile.sub(0.5).toVar();
				const share = fract(from).toVar();
				const known = float(byHeight).toVar();
				const at = (x: number, y: number): any => {
					const needles = textureLoad(builtUp.map, ivec2(floor(from).add(vec2(x, y)).clamp(0, Config.TerrainMaskResolution - 1))).y.mul(255);

					return select(needles.greaterThan(254.5), known, needles.div(254));
				};

				return mix(mix(at(0, 0), at(1, 0), share.x), mix(at(0, 1), at(1, 1), share.x), share.y);
			};

			const soil: PartmoorSoilProfile = {
				damp: [0.39, 0.30, 0.215], dry: [0.53, 0.44, 0.33],
				leaf: [0.32, 0.37, 0.215], straw: [0.47, 0.435, 0.27],
				gravel: [0.46, 0.43, 0.37], paving: YardPaving,
				soilLayer: 2, soilSize: 2.7, coarseLayer: 2, coarseSize: 14,
				bladeLayer: 4, bladeSize: 2, stoneLayer: 6, stoneSize: 2.2,
				slabLayer: 0, slabSize: 3, soilNormal: 3, grassNormal: 1, grassSize: 4,
				joints: YardJoints, cover: 0.85, stoneMix: 0.58, earthMix: 0.82, coarseMix: 0.46, grime: MaterialScale.terrain.grime
			};
			// Share the existing named noise function with the other terrain layers.
			const noises = {groundHash, groundNoise, groundTexture, groundYard};
			const {close, input} = getCloseLand(ground, {place: vPlace, slope: vSlope, view, getCover: () => max(
				max(smoothstep(0.35, 0.65, usage), smoothstep(0, 1.5, room)), max(smoothstep(0.5, 1, vSlope.length()), this.snow.getAmountNode(vPlace, vHeight))
			)}, soil, noises);
			const {color, bump, soilBump, coarse, reached} = Partmoor.groundSoil(TSL, {
				...input, land: land.texture, grass: grass.texture, usage, groundGrime
			}, soil, noises);
			/** How much of the bare earth is left to see: paving lies on it, then what follows here */
			const seen = close && smoothstep(0.45, 0.8, reached).oneMinus().toVar();

			if (close) {
				color.mulAssign(mix(vec3(1), close.color, seen));
				bump.assign(mix(bump, vec3(0.5, 0.5, 1), close.water.mul(seen)));
			}

			const bank = getBankGround(land.texture, at, vHeight, vSlope, vPlace.distance(view.camera));

			// At the very edge of a road there is still some gravel
			color.assign(mix(color, bank.color, bank.amount.mul(smoothstep(0.7, 1, usage).mul(0.35).oneMinus())));
			bump.assign(mix(bump, soilBump, bank.amount));

			const {firm, wild, bare: rocky, meadow} = getIslandGround(vPlace, at, vSlope.length(), vHeight);

			if (meadow) {
				color.assign(mix(color, meadow.color, meadow.amount));
				bump.assign(mix(bump, vec3(0.5, 0.5, 1), meadow.smooth));
			}

			const rock = getRock(vPlace, ground, vHeight, vSlope.length(), usage, coarse, soilBump);
			color.assign(mix(color, rock.color, rock.amount));
			bump.assign(mix(bump, rock.bump, rock.amount));

			const steep = getSteepGround(land.texture, vPlace.add(view.patternOffset), vHeight, vSlope, usage.clamp(0, 1).mul(wild), wall => this.tones.ageWall('retaining', vPlace, wall));

			// Bare rock only where nothing can hold on, or behind concrete: up to there a steep slope is as green as any other
			const bare = smoothstep(0.75, 1.25, vSlope.length().mul(firm).add(groundNoise(at.div(9).add(37)).sub(0.5).mul(0.4)));
			const steepness = steep.amount.mul(max(bare, smoothstep(0, 0.08, usage.mul(wild)))).mul(rocky).toVar();

			color.assign(mix(color, steep.color, steepness));
			bump.assign(mix(bump, vec3(0.5, 0.5, 1), steepness));

			const forest = getForestLand({
				land: land.texture, room, ground, position: vec3(vPlace.x, vHeight, vPlace.y), up: slopeToNormal(vSlope), sun: view.sun, cover: rock.amount.oneMinus(),
				needles: readNeedles
			});

			// No wood on a wall, and none on a cliff
			forest.amount = forest.amount.mul(steep.amount.mul(steep.wall).oneMinus()).mul(getHold(vSlope.length()));

			if (meadow) {
				// where the wood has no trees yet its floor is not seen either
				forest.amount = forest.amount.mul(meadow.amount.mul(smoothstep(2.2, 4, room).oneMinus()).oneMinus());
			}

			const up = slopeToNormal(vSlope).toVar();
			const normal = tilt(up, bump.xy.mul(2).sub(1).mul(MaterialScale.terrain.normal)).toVar();
			const roughness = float(0.9).toVar();

			if (close) {
				seen.mulAssign(bank.amount.oneMinus().mul(rock.amount.oneMinus()).mul(steepness.oneMinus()).mul(meadow ? meadow.amount.oneMinus() : 1));
				normal.assign(tilt(normal, close.slope.mul(seen).negate()));
				roughness.assign(mix(roughness, close.wetRoughness(roughness), seen));
			}

			const washed = marks?.soak?.({color, roughness, normal}, vPlace, vSurf, up, () => this.getBareSand(ground, up));

			if (washed) {
				forest.amount = forest.amount.mul(washed.oneMinus());
			}

			const snow = getSnow({color, roughness, normal}, vPlace, vHeight, up, ground, forest.amount);

			forest.amount = forest.amount.mul(snow.oneMinus());

			if (isDebugMode) {
				const flags = {
					forest: forest.amount, steep: step(0.5, steep.amount), apron: step(0.625, reached), band: step(0.3, reached)
				};

				color.assign(lightTerrain(color, flags));
				forest.color = lightTerrain(forest.color, flags);
			}

			const sea = getFarSea(water, at, vHeight, vPlace.distance(view.camera), view.time, MaterialScale.water.normal, this.getSky);

			if (!sea) {
				return {color, roughness, normal, forest};
			}

			forest.amount = forest.amount.mul(sea.amount.oneMinus());

			return {
				color: mix(color, sea.color, sea.amount),
				roughness: mix(roughness, sea.roughness, sea.amount),
				normal: mix(normal, sea.normal, sea.amount).normalize(),
				light: sea.light.mul(sea.amount),
				forest
			};
		}, MaterialScale.terrain, true);

		return material;
	}

	private createHouse(): any {
		const {view, pictures: {houses, nearHouses}} = this;
		const material = new THREE.MeshStandardNodeMaterial();
		const packed = attribute('normalId', 'vec4');
		const paint = attribute('paint', 'vec4');
		const place = uv();
		const isNextDoor = this.getNextDoor();
		const layers = tableNode(houses.table).element(int(varying(packed.w).mul(255).round())).toVar();
		const picture = (layer: any): any => texture(houses.texture, place).depth(int(layer.round()));
		// Close by, the walls that have sharper pictures show those
		const close = tableNode(getNearTable(nearHouses.table)).element(int(varying(packed.w).mul(255).round())).toVar();
		const nearness = smoothstep(NearFrom, NearFull, positionView.length()).mul(close.w);
		const seen = (far: any, near: any): any =>
			mix(picture(far), texture(nearHouses.texture, place).depth(int(near.round())), nearness);
		const mask = seen(layers.z, close.z).toVar();
		// Glass is dark, and mirrors what `getGlassLight` says instead of one even sky
		const glass = getGlassShare(mask).toVar();
		const panes = createWindowPanes();
		// How much of the usual reflection a window gives back, see windowPanes.ts
		const gloss = property('float');

		// A building that is drawn open stands somewhere else: its solid self shrinks to a point
		// The mesh of the tile says where it stands, not a table: in merged pages houses of far tiles
		// were drawn around the player (#363)
		material.positionNode = select(paint.w.lessThan(0.999), positionGeometry, vec3(0));
		material.colorNode = Fn(() => {
			Discard(isNextDoor);

			const color = seen(layers.x, close.x).rgb.mul(mix(vec3(1), varying(paint.xyz), mask.z)).toVar();
			const dim = float(0.4).toVar();

			gloss.assign(1);
			panes({id: int(varying(packed.w).mul(255).round()), place, glass, paint: varying(paint.xyz), color, dim, gloss});

			return vec4(toLinear(color.mul(getWallGrime(place, glass))).mul(mix(float(1), dim, glass)), 1);
		})();
		material.roughnessNode = mix(mask.x.mul(MaterialScale.house.roughness).min(1), 0.7, glass);
		material.metalnessNode = mask.y.mul(MaterialScale.house.metalness).min(1).mul(glass.oneMinus());
		material.normalNode = normalMap(seen(layers.y, close.y).xyz, MaterialScale.house.normal);
		material.emissiveNode = Fn(() => {
			const glow = vec3(0).toVar();
			const dx = dFdx(place).toVar();
			const dy = dFdy(place).toVar();
			const mirrored = vec3(0).toVar();
			const isCurtain = layers.w.sub(houses.table[ExtrudedTextures.FacadeGlass][3]).abs().lessThan(0.5);

			If(glass.greaterThan(0.01), () => {
				mirrored.assign(getGlassLight({
					sky: this.getSky(), place, offset: view.patternOffset, isCurtain, pixel: max(dx.length(), dy.length())
				}).mul(glass).mul(gloss));
			});

			If(view.windowLight.greaterThan(0), () => {
				// The glow of a curtain wall fills its whole picture: lit by four modules like the other walls it
				// makes blocks of 16 m (#444). There each pane, two to a module, has a lamp of its own
				const isGlass = layers.w.sub(houses.table[ExtrudedTextures.FacadeGlass][3]).abs().lessThan(0.5);
				const window = vec2(select(isGlass, floor(place.x.mul(2)),
					floor(place.x.add(floor(place.y).mul(3)).mul(0.25))), floor(place.y));
				const noise = groundHash(window.add(500)).toVar();
				// Some floors are busier than others, so that the lit windows do not make an even grid
				const busy = groundHash(vec2(floor(window.x.div(3)), window.y).add(90)).add(0.5);
				const isLit = step(view.windowLight.mul(view.windowLit).mul(busy).oneMinus(), noise);
				// Warm, plain and a few cold lamps; most of them dim, so that none burns out to white
				const hue = groundHash(window.add(130)).toVar();
				const lamp = mix(mix(vec3(1, 0.62, 0.3), vec3(1, 0.84, 0.6), smoothstep(0.35, 0.65, hue)),
					vec3(0.62, 0.76, 1), step(0.85, hue));
				const bright = groundHash(window.add(210));

				const power = isLit.mul(bright.mul(bright).mul(0.6).add(0.15)).toVar();

				If(isGlass, () => {
					// Panes smaller than a pixel would flicker: far away all get the average
					const far = smoothstep(0.6, 1.5, max(dx.x.abs(), dy.x.abs()).mul(2));
					const mean = view.windowLight.mul(view.windowLit).mul(0.35);
					// Brighter under the ceiling, so that floors stay apart
					power.assign(mix(power.mul(mix(0.35, 1, fract(place.y))), mean.mul(0.675), far).mul(view.glassGlow));
				});

				glow.assign(texture(houses.texture, place).depth(int(layers.w.round())).grad(dx, dy).rgb
					.mul(lamp).mul(power));

				// A little of the town's light on the walls, so that a tower keeps its shape against the sky
				const wall = toLinear(texture(houses.texture, place).depth(int(layers.x.round())).grad(dx, dy).rgb);

				glow.addAssign(wall.add(0.04).mul(vec3(0.55, 0.68, 1)).mul(view.wallNight)
					.mul(view.windowLight).div(view.windowGlow.max(0.001)));
			});

			return glow.mul(view.windowGlow).add(mirrored);
		})();

		return material;
	}

	/** That of the map's beaches */
	private getSand(place: GroundPlace, up: any): SnowedGround {
		const {texture: map, table} = this.pictures.ground;
		const [color, normal] = table[ProjectedTextures.Sand - 1];

		return {
			color: groundTexture(map, color, place, SandPicture).rgb, roughness: float(0.95),
			normal: tilt(up, groundTexture(map, normal, place, SandPicture).xy.mul(2).sub(1).mul(MaterialScale.ground.normal))
		};
	}

	/**
	 * The same color out of the picture of soil, which the land reads anyway: with the one of sand, the waves and the ground close by it would have
	 * more pictures than a shader may (16)
	 */
	private getBareSand(place: GroundPlace, up: any): SnowedGround {
		const {texture: map} = this.pictures.land;
		const grain = groundTexture(map, Soil.layer, place, Soil.size).rgb.dot(vec3(0.3, 0.6, 0.1)).div(Soil.light);
		const dune = groundNoise(place.at.div(7).add(3)).mul(0.6).add(groundNoise(place.at.div(1.9).add(51)).mul(0.4));

		return {
			color: vec3(...SandColor).mul(mix(1, grain, 0.3)).mul(mix(0.92, 1.08, dune)), roughness: float(0.95),
			normal: tilt(up, groundTexture(map, Soil.layer + 1, place, Soil.size).xy.mul(2).sub(1).mul(MaterialScale.terrain.normal).mul(0.6))
		};
	}

	/** As `surface`, with what has trodden on it */
	public createSurface(marks: GroundMarks): any {
		return this.createOnGround('surface', marks);
	}

	/** Flat things that take their height from the ground, and the fences that stand on it */
	private createOnGround(kind: 'surface' | 'road' | 'water' | 'paint' | 'fence', marks: GroundMarks = null): any {
		const {view} = this;
		const isFence = kind === 'fence';
		const material = new THREE.MeshStandardNodeMaterial({
			side: isFence ? THREE.DoubleSide : THREE.FrontSide,
			depthWrite: isFence,
			polygonOffset: !isFence,
			polygonOffsetFactor: -1,
			polygonOffsetUnits: -2
		});
		const packed = attribute('normalId', 'vec4');
		const vSlope = varyingProperty('vec2', 'vSlope');
		const vPlace = varyingProperty('vec2', 'vPlace');
		const vHeight = varyingProperty('float', 'vHeight');
		const vSurf = varyingProperty('vec2', 'vSurf');
		const getSnow = kind === 'surface' ? layOnSnow(material, this.snow, marks) : null;

		material.positionNode = Fn(() => {
			const ring = int(packed.y.mul(255).round()).toVar();
			const position = vec3(0).toVar();

			// Too far away, or still being built (`Nobody`)
			If(ring.lessThan(Nobody), () => {
				// No table with the places of the tiles here, see `TilePages`
				const corner = modelWorldMatrix.element(3).xz;
				const xz = positionGeometry.xz.add(corner).toVar();
				const shape = this.shape.getAt(xz, ring);

				vSlope.assign(shape.yz);
				vPlace.assign(xz);

				if (getSnow) {
					vHeight.assign(shape.x);
				}

				if (marks?.soak) {
					vSurf.assign(getSurfWater(xz).xy);
				}

				const onGround = positionGeometry.y.add(kind === 'surface' && canSurf() ? shape.x.sub(getSurfRoomBelow(xz)) : shape.x);
				const height = kind === 'water' ? select(
					positionGeometry.y.greaterThan(SeaLevelFlag / 2),
					this.shape.getSeaHeight(positionGeometry.y.sub(SeaLevelFlag), xz, shape.x), onGround
				) : onGround;

				position.assign(vec3(positionGeometry.x, height, positionGeometry.z));
			});

			return position;
		})();

		const flat = packed.xz.mul(255).sub(128).div(127);
		// y is not stored, see `packGround`
		const vNormal = varying(vec3(flat.x, sqrt(flat.dot(flat).oneMinus().max(0)), flat.y));
		const id = varying(packed.w).mul(255).round();

		if (isFence) {
			// Paint has no picture
			material.maskNode = isPaint(id).or(this.getGroundPicture(id).color.a.greaterThan(0.5));
		}

		setSurface(material, () => {
			const up = slopeToNormal(vSlope).toVar();
			const at = vPlace.add(view.patternOffset).toVar();

			// ?debug lights up one material (#458)
			const light = (surface: Surface): Surface => isDebugMode ? {
				...surface,
				color: lightById(surface.color, select(id.greaterThan(FringeFlag - 0.5).and(id.lessThan(254.5)), id.sub(FringeFlag), id))
			} : surface;

			switch (kind) {
				case 'road':
					return light(this.getRoad(at, id, up, vPlace, vSlope));
				case 'water': {
					Discard(this.isMadeGround(at, vNormal.x));
					// The flat strip of a ditch, where one looks into the trench instead
					Discard(id.equal(ProjectedTextures.Shore).and(uv().y.greaterThan(1.5)).and(uv().y.lessThan(TrenchFlag - 0.5))
						.and(isLandOpen(view.opening, vPlace, true)));
					// Corners of a coast tile say how high the sea lies there, see positionNode
					const isSea = step(SeaLevelFlag / 2, varying(positionGeometry.y)).toVar();

					// The waves are drawn there instead (`seaWaves.ts`)
					Discard(isSea.greaterThan(0.5).and(getWaveDepth(vPlace, view.camera).greaterThan(WavesFrom)));

					if (canSurf()) {
						// and there, with the bank of a stream that runs into it. The two do not meet the land along the same line: a ragged end, no straight one
						Discard(getSurfShare(vPlace).greaterThan(groundNoise(at.div(1.3)).mul(0.5)));
					}

					return light(this.getWater(at, id, isSea, up));
				}
				case 'paint':
					return light(this.getPaint(at, id, up));
			}

			const place = getGroundPlace(at);
			const isFringe = id.greaterThan(FringeFlag - 0.5).toVar();
			// The concrete of a ditch says in V how deep it is
			const isTrench = isFence ? uv().y.lessThan(TrenchMark / 2) : null;
			const pictureId = select(isFringe, id.sub(FringeFlag), id);
			const pictureAt = isFence ? select(isTrench.and(vNormal.y.greaterThan(0.99)), at.div(TrenchPicture), uv()) :
				select(isFringe, at.div(FringeMeters), uv());
			const close = isFence ? null : getCloseGround(pictureId, place, {
				place: vPlace, slope: vSlope, view, uv: pictureAt, getCover: () => this.snow.getAmountNode(vPlace, vHeight)
			});
			const picture = this.getGroundPicture(pictureId, pictureAt, close?.picture);

			if (isFence) {
				const curb = picture.color.rgb.toVar();
				const wall = getGroundPlace(getWallPlace(at, id, vNormal).toVar());
				const aboveGround = varying(positionGeometry.y);

				If(isTrench, () => {
					const depth = uv().y.sub(TrenchMark).mul(-TrenchPicture).toVar();

					curb.assign(getTrenchConcrete(curb, at, depth));

					// not its bed, which lies in the water
					const old = this.tones.ageWall('ditch', vPlace, {
						at: vec2(wall.at.x, depth.negate()), pixel: wall.pixel, facing: vNormal.normalize(), below: depth
					});

					if (old) {
						curb.assign(select(vNormal.y.greaterThan(0.99), curb, curb.mul(old)));
					}
				});

				const isTop = vNormal.y.greaterThan(0.99);
				const roughness = picture.mask.x.toVar();
				const normal = select(isTop, up, vNormal.normalize()).toVar();

				If(isHarbour(id), () => {
					const isSea = id.equal(ProjectedTextures.SeaWall);
					const tone = this.tones.read('concrete', vPlace);

					If(isTop, () => {
						const top = getHarbourFloor(this.harbourPictures, getHarbourPlace(place, vPlace, view), false, view.wetness, picture, {isSea, tone});

						curb.assign(top.color);
						roughness.assign(top.roughness);
						normal.assign(tilt(up, top.bump));
					}).Else(() => {
						// The sea lies at 0; a wall on land counts from the ground it stands on
						const side = getHarbourWall(this.harbourPictures, wall, select(isSea, aboveGround, positionWorld.y), isSea, view.wetness, {
							tones: this.tones, tone, facing: vNormal.normalize()
						});

						curb.assign(side.color);
						roughness.assign(side.roughness);
						normal.assign(normal.add(vec3(normal.z.negate(), 0, normal.x).mul(side.bump.x)).add(vec3(0, side.bump.y, 0)).normalize());
					});
				});

				// Lines along the road that are painted on the stone (mapmoor#175)
				If(isPaint(id), () => {
					const paint = this.getPaint(at, id, normal);

					curb.assign(paint.color);
					roughness.assign(paint.roughness);
				});

				// The curb of a quay beside a road (mapmoor's `getQuayWalls`): yellow and black, slanted, a metre from one yellow to the next
				If(id.equal(ProjectedTextures.QuayConcrete).and(uv().y.greaterThan(StripeMark / 2)), () => {
					const yellow = step(0.5, fract(uv().x.mul(4).add(uv().y.mul(4))));
					const wear = groundNoise(at.div(0.7)).mul(0.25).add(0.82);

					curb.assign(mix(vec3(0.035, 0.033, 0.03), vec3(0.72, 0.47, 0.025), yellow).mul(wear));
				});

				return light({color: curb, roughness, normal});
			}

			Discard(isFringe.and(this.isOutsideFringe(at)));
			Discard(this.isMadeGround(at, vNormal.x));
			Discard(isTooSteepToPave(at, vSlope));

			// Leaves and wire are thinner than a pixel: more or fewer pixels instead of a hard edge
			Discard(picture.color.a.lessThan(fract(sin(screenCoordinate.xy.dot(vec2(12.9898, 78.233))).mul(43758.5453)).clamp(0.02, 0.98)));

			this.sharpenConcrete(id, picture);

			const color = picture.color.rgb.toVar();
			const roughness = picture.mask.x.toVar();
			const normal = tilt(up, picture.normal.xy.mul(MaterialScale.ground.normal)).toVar();

			if (close) {
				color.mulAssign(close.color);
				normal.assign(tilt(mix(normal, up, close.water), close.slope.negate()));
				roughness.assign(close.wetRoughness(roughness));
			}

			If(isHarbour(id), () => {
				const floor = getHarbourFloor(
					this.harbourPictures, getHarbourPlace(place, vPlace, view), id.equal(ProjectedTextures.BreakwaterConcrete), view.wetness, picture,
					{near: view, tone: this.tones.read('concrete', vPlace)}
				);

				color.assign(floor.color);
				roughness.assign(floor.roughness);
				normal.assign(tilt(up, floor.bump));
			}).Else(() => {
				color.mulAssign(groundGrime(at, MaterialScale.ground.grime));
			});

			// Concrete before houses: one floor with stains, a few cracks and weeds, as the ground around it (createTerrain, yardColour.ts)
			If(id.equal(ProjectedTextures.Concrete), () => {
				const yard = groundYard(at, float(0.5), place.pixel, YardJoints);

				color.mulAssign(vec3(...ConcreteTint).mul(mix(1, yard.z, 0.6)).mul(groundNoise(at.div(6)).mul(0.14).add(0.93)));
			});

			marks?.soak?.({color, roughness, normal}, vPlace, vSurf, up, () => this.getSand(place, up), select(isGreen(select(isFringe, id.sub(FringeFlag), id)), 1, 0));
			// Rock and grass that the map has up there
			marks?.lay('sand', {color, roughness, normal}, vPlace, place.pixel,
				select(select(isFringe, id.sub(FringeFlag), id).equal(ProjectedTextures.Sand), 1, 0));
			getSnow({color, roughness, normal}, vPlace, vHeight, up, place);

			return light({color, roughness, normal});
		}, MaterialScale[kind === 'fence' || kind === 'surface' ? 'ground' : kind], kind === 'water');

		return material;
	}

	/** Where a road is cut into the land nothing grows, up to a ragged edge on the bank. share: see mapmoor's `cutInCell` */
	private isMadeGround(at: any, share: any): any {
		const patches = groundNoise(at.div(2.1).add(13)).mul(0.6).add(groundNoise(at.div(0.6).add(37)).mul(0.4));

		return share.greaterThan(patches.mul(0.5).add(0.08));
	}

	/** The edge of an area: U runs across it. Ragged patches, fewer towards the outside and the inside */
	private isOutsideFringe(at: any): any {
		const patches = groundNoise(at.div(2.6).add(31)).mul(0.55).add(groundNoise(at.div(0.9).add(5)).mul(0.3))
			.add(groundNoise(at.div(0.3)).mul(0.15));

		return uv().x.mul(2).sub(1).abs().greaterThan(smoothstep(0.22, 0.78, patches));
	}

	private get harbourPictures(): {texture: any; layers: number[]} {
		const {ground} = this.pictures;

		return {texture: ground.texture, layers: ground.table[ProjectedTextures.QuayConcrete - 1]};
	}

	/**
	 * Concrete before houses is also a picture of the land, which a phone with room keeps larger than those of the paving (#1464): it is
	 * read there, for no memory at all. Where both are as large nothing is added to the shader
	 */
	private sharpenConcrete(id: any, picture: {color: any; normal: any}): void {
		const {land, ground} = this.pictures;

		if (land.size <= ground.size) {
			return;
		}

		// Upside down here (`isFlipped`)
		const place = vec2(uv().x, uv().y.oneMinus()).toVar();
		const dx = dFdx(place).toVar();
		const dy = dFdy(place).toVar();

		picture.normal = picture.normal.toVar();

		If(id.equal(ProjectedTextures.Concrete), () => {
			const read = (layer: number): any => texture(land.texture, place).depth(int(layer)).grad(dx, dy);

			picture.color.rgb.assign(read(ConcreteLayer).rgb);
			picture.normal.xy.assign(read(ConcreteNormalLayer).xy.mul(2).sub(1));
		});
	}

	/** close: where closeGround.ts draws stones of its own, those of the picture are not read */
	private getGroundPicture(id: any, place: any = uv(), close: ClosePicture = null): {color: any; normal: any; mask: any; layers: any} {
		const {ground} = this.pictures;
		const layers = this.groundTable.element(int(id).sub(1).clamp(0, ground.table.length - 1)).toVar();

		if (close) {
			const readClose = (layer: any): any => texture(ground.texture, close.uv).depth(int(layer.round())).grad(close.dx, close.dy);
			const normal = vec3(0, 0, 1).toVar();
			const mask = vec4(CloseRoughness, 0, 0, 1).toVar();

			If(close.flat.lessThan(0.97), () => {
				normal.assign(mix(readClose(layers.y).xyz.mul(2).sub(1), normal, close.flat));
				mask.assign(mix(readClose(layers.z), mask, close.flat));
			});

			return {color: readClose(layers.x).toVar(), normal, mask, layers};
		}

		const read = (layer: any): any => texture(ground.texture, place).depth(int(layer.round())).toVar();

		return {color: read(layers.x), normal: read(layers.y).xyz.mul(2).sub(1), mask: read(layers.z), layers};
	}

	/** What the UV of a road says, see mapmoor's getRoadUV. Lengths in meters */
	private readLanes(place: any, isMarked: any): RoadLanes {
		// The whole number in front of the U says how many lanes there are
		const code = floor(place.x.div(3)).toVar();
		const lanes = mod(code, 81);
		const forward = mod(lanes, 9).toVar();
		const backward = floor(lanes.div(9)).toVar();
		const left = float(0.5).sub(forward.div(LanesAcross)).toVar();
		const right = float(0.5).add(backward.div(LanesAcross));
		const across = place.x.sub(code.mul(3)).sub(1).toVar();
		const edge = across.sub(left).min(right.sub(across)).mul(RoadPicture).toVar();
		const road = vec2(across.sub(left).mul(RoadPicture), place.y.mul(12)).toVar();
		// The seed counts to 8, streets without a line in the middle add 8 to it. Motorways and their ramps have -1, or -2 without that line
		const look = floor(code.div(81)).toVar();
		const isMotorway = look.lessThan(-0.5).toVar();
		const isDivided = look.greaterThan(-1.5).and(look.lessThan(7.5)).toVar();
		const {roadWear, motorwayWear} = MaterialScale;
		const amount = Object.fromEntries(Object.entries(roadWear).map(([name, value]) => [
			name, select(isMotorway, motorwayWear[name as keyof typeof motorwayWear], value).toVar()
		])) as unknown as RoadAmount;

		return {
			forward, backward, across, edge, road, isDivided, amount, seed: mod(look, 8), busy: select(isMarked.and(isDivided), 1, 0)
		};
	}

	/**
	 * Cracks, holes and repairs near the camera that go down (#1420), asked before anything of the road is drawn and outside any `If()`: it looks at the
	 * pixels beside. With it comes what was worked out on the way
	 */
	private getNearRoad({at, ground, id, isArea, isAsphalt, isMarked, meters, slope}: {
		at: any; ground: GroundPlace; id: any; isArea: any; isAsphalt: any; isMarked: any; meters: any; slope: any;
	}): NearRoad {
		const {seed: number, busy, ...rest} = this.readLanes(uv(), isMarked);
		// A variable each, as all that is asked inside one `If()` and again outside it: otherwise it is worked out in there alone
		const lanes = {...rest, seed: number.toVar(), busy: busy.toVar()};
		const {road, seed, amount} = lanes;
		const isPaved = isAsphalt.toVar();
		const wear: RoadWear = {
			tone: float(1).toVar(), track: float(0).toVar(), polish: float(0).toVar(), tar: float(0).toVar(), crack: float(0).toVar(), repair: float(0).toVar()
		};
		const tired = float(0).toVar();
		const mend = {edge: float(9).toVar(), way: vec2(1, 0).toVar(), fresh: float(0.5).toVar()};
		const hasLanes = isArea.not().toVar();

		If(hasLanes, () => {
			If(isPaved, () => {
				const {close, ...found} = getRoadWear({...lanes, laneMeters: LaneMeters, pixel: ground.pixel, isClose: true});

				for (const [name, value] of Object.entries(found)) {
					wear[name as keyof typeof found].assign(value);
				}

				tired.assign(close.net);
				mend.edge.assign(close.mend.edge);
				mend.way.assign(close.mend.way);
				mend.fresh.assign(close.mend.fresh);
			});
		}).Else(() => {
			// Nobody has worked out yet where a yard is tired: in some places, larger than those of a lane
			tired.assign(smoothstep(YardTired[0], YardTired[1], groundNoise(at.div(2.6).add(17)).mul(0.7).add(groundNoise(at.div(0.9).add(61)).mul(0.3))));
		});

		const close = getCloseGround(select(isArea, ProjectedTextures.Asphalt, id), ground, {
			place: meters, slope, view: this.view, getCover: () => float(0),
			road: {road, hasLanes, laneMeters: LaneMeters, seed: select(hasLanes, seed, 11), track: wear.track, tired, holes: select(hasLanes, amount.repair.min(1), 1), mend}
		});

		// The net of `getRoadWear` is flat: it goes where there is one with a depth
		wear.crack.mulAssign(mix(1, close.near.oneMinus(), step(0.01, tired)));

		return {...close, color: close.color.toVar(), lanes, wear};
	}

	/**
	 * Asphalt of small stones, crisp lines, dust at the very edge. How it ages: roadWear.ts
	 *
	 * @param meters from the pivot
	 * @param slope how the land rises there towards x and z
	 */
	private getRoad(at: any, id: any, up: any, meters: any, slope: any): Surface {
		const {ground: pictures} = this.pictures;
		const {wetness} = this.view;
		const {Asphalt, AsphaltRoad, AsphaltUnmarkedRoad, ConcreteRoad, Gravel} = ProjectedTextures;
		const [gravelLayer, gravelNormalLayer] = pictures.table[Gravel - 1];

		const flat = getGroundPlace(at);
		const place = uv();
		const isFringe = id.greaterThan(FringeFlag - 0.5).toVar();
		const isAsphalt = id.lessThan(AsphaltUnmarkedRoad + 0.5).or(isFringe);
		const isMarked = id.equal(AsphaltRoad).or(id.equal(ConcreteRoad));
		const isArea = id.equal(Asphalt).or(isFringe);

		Discard(isFringe.and(this.isOutsideFringe(at)));

		const near = hasCloseRoad() ? this.getNearRoad({at, ground: flat, id, isArea, isAsphalt, isMarked, meters, slope}) : null;
		const ground = near ? {...flat, at: flat.at.add(near.shift).toVar()} : flat;
		const sidePixel = fwidth(place.x).mul(RoadPicture).toVar();
		const bareLayer = this.groundTable.element(int(select(isMarked, id, id.sub(1)).clamp(0, pictures.table.length - 1))).x;
		const concrete = texture(pictures.texture, place).depth(int(bareLayer.round())).rgb;
		const big = groundNoise(at.div(17)).mul(0.55).add(groundNoise(at.div(5.3).add(40)).mul(0.3))
			.add(groundNoise(at.div(1.4).add(80)).mul(0.15)).toVar();
		const fine = groundNoise(at.div(1.9).add(9)).mul(0.6).add(groundNoise(at.div(0.45).add(70)).mul(0.4)).toVar();
		const stones = groundTexture(pictures.texture, gravelLayer, ground, 0.8).rgb;
		const stoneBump = groundTexture(pictures.texture, gravelNormalLayer, ground, 0.8).xy.mul(2).sub(1);
		const stone = select(isAsphalt, stones.dot(vec3(0.3, 0.6, 0.1)).sub(0.386).mul(3.5).add(0.5).clamp(0, 1), 0.5).toVar();
		const asphalt = vec3(0.3, 0.3, 0.295).mul(mix(0.9, 1.1, smoothstep(0.25, 0.75, big)))
			.mul(mix(0.96, 1.04, fine)).mul(mix(0.62, 1.38, stone));
		const color = select(isAsphalt, asphalt, concrete).toVar();
		const roughness = float(0.9).toVar();
		const bump = float(1).toVar();

		If(isArea.not(), () => {
			const lanes = near?.lanes ?? this.readLanes(place, isMarked);
			const {forward, backward, across, edge, road, isDivided, amount} = lanes;

			If(isAsphalt, () => {
				const wear = near?.wear ?? getRoadWear({...lanes, laneMeters: LaneMeters, pixel: ground.pixel});
				// Wheels and repairs leave less of the stones to see
				const smooth = wear.polish.mul(0.35).add(wear.repair.mul(0.3)).toVar();
				// Rain stands in the tracks first
				const water = smoothstep(0, 0.35, wetness.sub(wear.track.mul(0.5).add(0.15).oneMinus().mul(0.65))).toVar();

				color.assign(mix(color, vec3(0.3, 0.3, 0.295), smooth).mul(wear.tone));
				color.mulAssign(wear.crack.mul(0.62).oneMinus());
				color.assign(mix(color, TarColor, wear.tar.mul(0.82)));
				color.mulAssign(wetness.mul(0.4).oneMinus());
				roughness.assign(mix(wear.polish.mul(-0.2).add(0.9), 0.5, wear.tar));
				roughness.assign(mix(roughness, 0.08, water));
				bump.assign(mix(smooth.oneMinus(), 0, max(wear.tar.mul(0.8), water)));
			});

			if (near) {
				color.mulAssign(near.color);
			}

			If(isMarked, () => {
				// The lines lie where the line of sight meets the road
				const line = near ? {
					road: near.road, edge: near.road.x.min(forward.add(backward).mul(LaneMeters).sub(near.road.x)).toVar(),
					across: across.add(near.road.x.sub(road.x).div(RoadPicture))
				} : {road, edge, across};
				const middle = line.across.sub(0.5).mul(RoadPicture).toVar();
				const isTwoWay = isDivided.and(forward.greaterThan(0)).and(backward.greaterThan(0));
				const yellow = select(isTwoWay, paintLine(middle.abs().sub(0.12).abs(), 0.06, sidePixel), 0);
				// Between lanes of one direction: 4 m of line, 6 m without
				const lane = fract(line.road.x.div(LaneMeters).add(0.5)).sub(0.5).abs().mul(LaneMeters);
				const dash = paintLine(mod(line.road.y, 10).sub(5).abs(), 2, ground.pixel);
				// 0.7 m from the edge, which is at 0.15 here: `getRoadUV` leaves that much out on either side. A street of one lane is 4 m
				// wide and not 3, its line is further in anyway. Red lines lie beside it: mapmoor's `getEdgeLine` has to say the same
				const lanesInAll = forward.add(backward);
				const inset = select(lanesInAll.greaterThan(1.5), float(0.85).sub(float(0.07).div(lanesInAll.max(1))), 0.7);
				const white = paintLine(line.edge.sub(inset).abs(), 0.075, sidePixel)
					.max(paintLine(lane, 0.05, sidePixel).mul(dash).mul(step(1, line.edge)).mul(step(1, middle.abs())).mul(select(isDivided, 1, 0)));
				// Paint fills the gaps between the stones and wears off their tops first
				const kept = smoothstep(0.62, 0.9, stone.mul(0.55).add(fine.mul(0.25)).add(big.mul(0.35))).mul(0.45).add(0.1).oneMinus();
				// It breaks with the cracks, and none is left in a hole
				const worn = near ? kept.mul(near.paint) : kept;
				const shade = mix(0.9, 1.05, stone);

				color.assign(mix(color, vec3(0.78, 0.775, 0.75).mul(shade), white.mul(worn)));
				color.assign(mix(color, vec3(0.8, 0.6, 0.13).mul(shade), yellow.mul(worn)));
			});

			// The edge crumbles, dust and small stones collect there; they do not reach the line
			If(edge.lessThan(0.5).and(amount.edge.greaterThan(0)), () => {
				const ragged = groundNoise(road.mul(vec2(3.1, 2.3))).sub(0.5).mul(0.34).add(groundNoise(road.mul(11)).sub(0.5).mul(0.1));
				const dust = smoothstep(0.2, 0.04, edge.add(ragged)).add(smoothstep(0.3, 0, edge).mul(0.25)).clamp(0, 1).toVar();

				color.assign(mix(color, groundTexture(pictures.texture, gravelLayer, ground, 2.2).rgb, dust.mul(0.8).mul(amount.edge.min(1))));
			});
		});

		const tilted = stoneBump.mul(select(isAsphalt, bump.mul(0.45), 0)).mul(MaterialScale.road.normal);

		if (near) {
			color.mulAssign(select(isArea, near.color, 1));

			return {color, roughness: near.wetRoughness(roughness), normal: tilt(up, tilted.mul(near.water.oneMinus()).sub(near.slope))};
		}

		return {color, roughness, normal: tilt(up, tilted)};
	}

	/** The roadway on the deck of a bridge (three/bridges.ts), as on the ground: mapmoor's `getRoadUV` in its U, and which of `ProjectedTextures` it is in `road` */
	public createDeck(): any {
		const material = new THREE.MeshStandardNodeMaterial();
		const id = varying(attribute('road', 'float')).round();

		setSurface(material, () => {
			const at = positionWorld.xz.add(this.view.patternOffset).toVar();
			const up = varying(attribute('normal', 'vec3')).normalize().toVar();

			return this.getRoad(at, id, up, positionWorld.xz, up.xz.div(up.y.max(0.1)).negate());
		}, MaterialScale.ground);

		return material;
	}

	/** White paint, whole and clean (#203): only a little darker where wheels go over it */
	private getPaint(at: any, id: any, up: any): Surface {
		const wear = groundNoise(at.div(0.9).add(21)).mul(0.6).add(groundNoise(at.div(0.12).add(57)).mul(0.4)).toVar();

		return {
			color: select(
				id.equal(ProjectedTextures.RedPaint), vec3(0.45, 0.045, 0.03),
				select(id.equal(ProjectedTextures.YellowPaint), vec3(0.8, 0.6, 0.1), vec3(0.82, 0.815, 0.79))
			).mul(mix(1, 0.86, smoothstep(0.4, 0.8, wear))),
			roughness: float(0.85),
			normal: up
		};
	}

	private getWater(at: any, id: any, isSea: any, up: any): Surface {
		// Meters to the bank; plain water is out of reach of any
		const shore = select(id.equal(ProjectedTextures.Shore), uv().x, 1000).toVar();

		// V: how much of a town it is there. Plain water has other things in its UV
		const bank = getWaterBank(this.pictures.land.texture, at, shore, select(id.equal(ProjectedTextures.Shore), uv().y, 0));

		return getWaterSurface(this.pictures.water, at, shore, this.view.time, MaterialScale.water.normal, bank, isSea, up, this.getSky());
	}

	/**
	 * Is this a piece of the house next door? Houses in a row overlap by some centimeters, and a wall of the one stood
	 * in the rooms of the other: along the side walls of the house that the camera is in, nothing but its own rooms is drawn
	 */
	private getNextDoor(): any {
		const {place, size, height} = this.view.room;
		const from = positionWorld.xz.sub(place.xy);
		const across = from.x.mul(place.w).sub(from.y.mul(place.z)).abs();
		const behind = from.x.mul(place.z).add(from.y.mul(place.w)).negate();
		const front = select(positionWorld.y.lessThan(height.z), size.z, size.w);

		return size.x.greaterThan(0).and(across.lessThan(size.x)).and(across.greaterThan(size.x.sub(NextDoorReach)))
			.and(behind.greaterThan(front)).and(behind.lessThan(size.y))
			.and(positionWorld.y.greaterThan(height.x)).and(positionWorld.y.lessThan(height.y));
	}

	/**
	 * Position and normal of a model that is placed many times: x, y, z, scale and turn
	 *
	 * @param isStretched each instance is wider, higher and deeper in its own way too
	 */
	private placeInstance(material: any, isOnWheels: boolean = false, isStretched: boolean = false): void {
		const place = attribute('place', 'vec4');
		const rotate = (v: any): any => this.turnInstance(v);

		material.positionNode = isOnWheels ? Fn(() => {
			const offset = rotate(positionGeometry).mul(place.w).toVar();
			const slope = this.shape.getAt(modelWorldMatrix.mul(vec4(place.xyz, 1)).xz, FineRings).yz.clamp(-MaxLean, MaxLean);

			// All wheels on the ground: what is longer than wide goes up the road with its nose first
			return offset.add(place.xyz).add(vec3(0, offset.xz.dot(slope), 0));
		})() : rotate(isStretched ? positionGeometry.mul(attribute('stretch', 'vec3')) : positionGeometry).mul(place.w).add(place.xyz);
		material.normalNode = this.toFacingView(varying(rotate(
			isStretched ? attribute('normal', 'vec3').div(attribute('stretch', 'vec3')) : attribute('normal', 'vec3')
		)));
	}

	/** The color of a shutter on the plain blocks, by the number of whole rounds in its turn (wallShutters.ts): one draw for all of them */
	private getTurnColor(): any {
		const colors = ShutterColors.map(color => vec3(...[16, 8, 0].map(shift => (color >> shift & 255) / 255) as [number, number, number]));
		const number = attribute('turn', 'float').div(ColorTurn).round();

		return colors.slice(1).reduce((found: any, color, i) => select(number.equal(i + 1), color, found), colors[0]);
	}

	private turnInstance(v: any): any {
		const angle = attribute('turn', 'float');
		const c = cos(angle);
		const s = sin(angle);

		return vec3(c.mul(v.x).add(s.mul(v.z)), v.y, c.mul(v.z).sub(s.mul(v.x)));
	}

	private toFacingView(normal: any): any {
		return cameraViewMatrix.mul(vec4(normal, 0)).xyz.normalize();
	}

	/**
	 * @param hasPicture each mesh brings its own (`ownPicture.ts`); without one the shared palette is used
	 * @param isOnWheels leans with the ground it stands on
	 * @param isTownhouse the palette models of HouseModels, at all three distances, and what hangs on the plain blocks (#1330): the same parts
	 */
	public createInstance(hasPicture: boolean = false, isOnWheels: boolean = false, isTownhouse: boolean = false): any {
		const material = new THREE.MeshStandardNodeMaterial({side: hasPicture ? THREE.DoubleSide : THREE.FrontSide, roughness: 0.8});

		// All of them, so that they share the shader of their shadows: most are as they are, `setInstances` fills in the ones
		this.placeInstance(material, isOnWheels, !isOnWheels);
		material.roughnessNode = materialRoughness.mul(MaterialScale.model.roughness).min(1);
		material.colorNode = Fn(() => {
			const isTiled = varying(uv().x.lessThan(-4).select(1, 0));
			const isManyColored = uv().x.greaterThan(4);
			const place = varying(vec2(uv().x.add(uv().x.lessThan(-4).select(8, 0)).sub(isTownhouse ? isManyColored.select(ManyColored, 0) : 0), uv().y));
			const tint = attribute('color', 'vec3').mul(isTownhouse ? select(isManyColored, this.getTurnColor(), vec3(1)) : 1);
			const normal = attribute('normal', 'vec3').abs();
			const wall = varying(vec2(select(normal.x.greaterThan(normal.z), positionGeometry.z, positionGeometry.x), positionGeometry.y));
			const color = (hasPicture ? ownPicture('picture', place) : texture(this.palette, place)).toVar();
			const shade = this.getTileShade(wall);

			if (isTownhouse) {
				// Include the instance group's translation and wrap at the same period as the moving map pivot.
				const origin = modelWorldMatrix.element(3).xz.add(attribute('place', 'vec4').xz).add(this.view.patternOffset);
				const seed = varying(groundHash(floor(mod(origin, PatternSize)))).setInterpolation('flat');

				paintSideWall(color, wall, seed, MaterialScale.house.grime);
			}

			Discard(color.a.lessThan(0.5));

			// Furniture has pictures of its own, and stands along those walls
			if (!hasPicture) {
				Discard(this.getNextDoor());
			}

			return vec4(toLinear(color.rgb.mul(varying(tint)).mul(select(isTiled.greaterThan(0.5), shade, 1))), 1);
		})();

		return material;
	}

	/**
	 * Leaves, petals and pots of the models in objects/models/plantList.ts.
	 * `isFar` is the last level of detail, pictures crossing each other. Each mesh brings its own picture (`ownPicture.ts`)
	 */
	public createFoliage(isFar: boolean): any {
		const material = new THREE.MeshStandardNodeMaterial({side: THREE.DoubleSide, roughness: 0.95});
		const isCard = uv().x.greaterThan(1.5);
		// A sheet with four pictures across and not eight is marked by 2 farther down (Plants.ts)
		const isOfFour = uv().y.greaterThan(1.5);
		const place = isFar ? varying(vec2(uv().x.sub(select(isCard, float(2), float(0))), uv().y.sub(select(isOfFour, float(2), float(0))))) : uv();
		const color = ownPicture('picture', place, true);
		// Small copies of a cut-out picture lose their leaves: the further, the less it takes to be there
		const texel = fwidth(place.mul(ownPictureSize('picture')));
		const alpha = color.a.mul(max(texel.x, texel.y).log2().max(0).mul(isFar ? varying(select(isCard, float(0), float(0.25))) : 0.25).add(1));

		this.placeInstance(material);
		material.roughnessNode = materialRoughness.mul(MaterialScale.foliage.roughness).min(1);
		// Normals of leaves point out from the crown: turned round on their backs, half of a tree would be black.
		// placeInstance gives a normal of its own, which three.js leaves as it is on back faces
		material.colorNode = vec4(color.rgb.mul(varying(toLinear(attribute('color', 'vec3')))), 1);

		if (isFar) {
			this.turnCards(material, isCard);

			// The picture seen from its edge would show as a line
			const face = dFdx(positionView).cross(dFdy(positionView)).normalize();
			const seen = smoothstep(0.12, 0.5, face.dot(positionView.normalize()).abs());

			material.maskNode = alpha.mul(seen).greaterThan(0.4);
			// Only the picture seen from above casts a shadow: the upright ones would shade each other in hard
			// stripes. In the far pictures of meshmoor it is every fourth square in a row
			const across = varying(select(isOfFour, float(4), float(8)));

			material.maskShadowNode = alpha.greaterThan(0.4).and(mod(floor(place.x.mul(across).add(0.001)), 4).equal(3).or(varying(select(isCard, float(1), float(0))).greaterThan(0.5)));
		} else {
			material.maskNode = alpha.greaterThan(0.4).and(isLeafSeen());
			material.maskShadowNode = alpha.greaterThan(0.4);
		}

		return material;
	}

	/**
	 * Whole plants a few pixels high as one upright picture (objects/models/flatPlants.ts), in the shader of the other far plants: two more shaders
	 * would be more than the pictures save on a slow phone. Told apart by their place in the picture, which is 2 farther to the right.
	 * They turn to who looks: the camera, and the sun for the shadow
	 */
	private turnCards(material: any, isCard: any): void {
		const place = attribute('place', 'vec4');
		const normal = attribute('normal', 'vec3');
		// All alike would look like a wallpaper: by their own turn half of them are the other way round, and each looks past the camera a little
		const lot = fract(attribute('turn', 'float').mul(97.13));
		const mirrored = select(lot.lessThan(0.5), float(-1), float(1));
		const past = fract(lot.mul(2)).sub(0.5).mul(CardTurn);
		const rightOf = (to: any): any => vec3(
			to.z.mul(cos(past)).add(to.x.mul(sin(past))), 0, to.z.mul(sin(past)).sub(to.x.mul(cos(past)))
		).add(vec3(0.0001, 0, 0)).normalize();
		// It leans back when seen from above, or only its upper edge would be there
		const turnTo = (to: any): any => {
			const right = rightOf(to).toVar();

			return right.mul(positionGeometry.x.mul(mirrored)).add(to.cross(right).normalize().mul(positionGeometry.y)).mul(place.w).add(place.xyz);
		};
		const getEye = (): any => cameraPosition.sub(modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz).normalize();
		const usualPosition = material.positionNode;

		material.positionNode = Fn(() => select(isCard, turnTo(getEye().toVar()), usualPosition))();
		// Behind the tree by its own breadth, which does not move the shadow on the ground: it would lie on the picture itself
		material.castShadowPositionNode = Fn(() => select(
			isCard, turnTo(this.view.sun).sub(this.view.sun.mul(place.w.mul(ShadowBehind))), usualPosition
		))();
		material.normalNode = this.toFacingView(varying(Fn(() => {
			const right = rightOf(getEye()).toVar();

			return select(
				isCard,
				right.mul(normal.x.mul(mirrored)).add(vec3(right.z.negate(), 0, right.x).mul(normal.z)).add(vec3(0, normal.y, 0)),
				this.turnInstance(normal)
			);
		})()));
	}

	/** Ceramic tiles 24 x 6 cm in running bond. Far away the joints fade to their average */
	private getTileShade(wall: any): any {
		const scaled = wall.div(vec2(0.24, 0.06)).toVar();
		const width = fwidth(scaled).toVar();
		const tile = vec2(scaled.x.add(mod(floor(scaled.y), 2).mul(0.5)), scaled.y).toVar();
		const joint = vec2(0.03, 0.12);
		const edge = float(0.5).sub(fract(tile).sub(0.5).abs());
		const line = smoothstep(joint.sub(width.mul(0.5)), joint.add(width.mul(0.5)), edge).oneMinus().toVar();
		const coverage = mix(line.x.add(line.y).sub(line.x.mul(line.y)), 0.28, max(width.x, width.y).mul(1.5).sub(0.3).clamp(0, 1));
		// Every tile is fired a little differently
		const tone = groundHash(floor(tile).add(4000)).sub(0.5);

		return coverage.mul(-0.3).add(1.084).add(tone.mul(0.12).mul(width.y.mul(2).sub(0.5).clamp(0, 1).oneMinus()));
	}

	private createTree(): any {
		const {trees} = this.pictures;
		const material = new THREE.MeshStandardNodeMaterial({roughness: 0.9});
		const layer = int(varying(attribute('seed', 'float')).round().mul(2));

		const color = texture(trees.texture, uv()).depth(layer);

		this.placeInstance(material);
		material.roughnessNode = materialRoughness.mul(MaterialScale.tree.roughness).min(1);
		// A mask and not Discard: the shadow has to know the shape of the leaves
		material.maskNode = color.a.greaterThan(0.5);
		// Toward the green of the models that stand nearer (plantList.ts)
		material.colorNode = vec4(toLinear(color.rgb.mul(vec3(1.3, 1.42, 1.15)).min(1)), 1);

		return material;
	}

	private createWire(): any {
		const material = new THREE.MeshStandardNodeMaterial({roughness: 0.8});
		const [z, y] = [attribute('turns', 'vec3').z, attribute('turns', 'vec3').y];
		const rotate = mat3(cos(y), 0, sin(y).negate(), 0, 1, 0, sin(y), 0, cos(y))
			.mul(mat3(cos(z), sin(z), 0, sin(z).negate(), cos(z), 0, 0, 0, 1));

		material.positionNode = rotate.mul(positionGeometry.mul(attribute('stretch', 'vec3'))).add(attribute('place', 'vec3'));
		material.normalNode = this.toFacingView(varying(rotate.mul(attribute('normal', 'vec3'))));
		material.roughnessNode = materialRoughness.mul(MaterialScale.wire.roughness).min(1);
		material.colorNode = vec4(toLinear(texture(this.palette, uv()).rgb), 1);

		return material;
	}
}
