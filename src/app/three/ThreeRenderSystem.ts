import {photoFrame} from "~/app/screenshot";
import {getRiderTilt} from "~/app/three/scooterCockpit";
import '../../../partmoor/budget.js';
import {StreetPower} from "~/app/three/streetLights";
import '../../../partmoor/smooth/warmup.js';
import '../../../partmoor/smooth/sendless.js';
import '../../../partmoor/smooth/keepshaders.js';
import {spreadShaders} from '../../../partmoor/spread/perf/keepshaders.js';
import * as THREE from 'three/webgpu';
import letGo from "~/app/three/letGo";
import restBehind from "~/app/three/restBehind";
import weather from "~/app/world/weather/Weather";
import {CSMShadowNode} from 'three/addons/csm/CSMShadowNode.js';
import Menu from "~/app/menu/menuState";
import System from "~/app/System";
import SceneSystem from "~/app/systems/SceneSystem";
import TerrainSystem from "~/app/systems/TerrainSystem";
import MapTimeSystem from "~/app/systems/MapTimeSystem";
import SettingsSystem from "~/app/systems/SettingsSystem";
import FittingsSystem from "~/app/systems/FittingsSystem";
import FurnitureSystem from "~/app/systems/FurnitureSystem";
import TileSystem from "~/app/systems/TileSystem";
import Config from "~/app/Config";
import Tile from "~/app/objects/Tile";
import InstancedObject from "~/app/objects/InstancedObject";
import GenericInstancedObject from "~/app/objects/GenericInstancedObject";
import StretchedInstancedObject from "~/app/objects/StretchedInstancedObject";
import ModelManager from "~/app/objects/models/ModelManager";
import type {ModelSourceBuffers} from "~/app/objects/models/ModelManager";
import {addSurface} from "~/app/three/surfaceKit";
import ModelPalette from "~/app/objects/models/ModelPalette";
import ResourceLoader from "~/app/world/ResourceLoader";
import {ExtrudedLayers, ProjectedLayers, TreePictures} from "~/app/surfaces/pictureLayers";
import {GroundPictures} from "~/app/surfaces/groundPictures";
import {
	InstanceStructure, InstanceStructureSchemas, Tile3DInstanceLODConfig, Tile3DInstanceType
} from "~/lib/tile-processing/tile3d/features/Tile3DInstance";
import {Tile3DBuffersExtruded, Tile3DBuffersProjected} from "~/lib/tile-processing/tile3d/buffers/Tile3DBuffers";
import Vec2 from "~/lib/math/Vec2";
import AABB3D from "~/lib/math/AABB3D";
import MathUtils from "~/lib/math/MathUtils";
import {getRockShare} from "./rock";
import SnowCover from "./SnowCover";
import GroundHeights from "~/app/three/GroundHeights";
import {FineRings} from "~/app/three/ringGrid";
import {getLongLensFov, isZombieView} from "~/app/three/bodycamMotion";
import MapLight from "~/app/three/light";
import loadOutdoor from "~/app/three/outdoor";
import {getShadowFar, getShadowSize, setShadowBias} from "~/app/three/shadowTuning";
import BuiltUpLand from "~/app/three/BuiltUpLand";
import GroundTones from "~/app/three/GroundTones";
import OccupiedGround from "~/app/three/OccupiedGround";
import PictureArray from "~/app/three/PictureArray";
import {NearPictures} from "~/app/three/nearFacades";
import {toHarbourPattern} from "~/app/three/harbourPattern";
import MapMaterials, {createViewUniforms, PatternSize, ViewUniforms} from "~/app/three/materials";
import {createWaterPicture} from "~/app/three/waterSurface";
import {setWaterQuality, setWaterRenderer} from "~/app/three/waterExtras";
import PictureQuality from "~/app/three/PictureQuality";
import thinOut from "~/app/three/thinOut";
import sortViews, {InstanceShape, SortedInstances} from "~/app/three/sortViews";
import ShadowViews, {prepareCamera, prepareShadowCamera, setViews, ShadowLayer, Views} from "~/app/three/views";
import {installDrawParts} from "~/app/three/drawParts";
import findSeenLand from "~/app/three/landBlocks";
import {allowAlike, installDrawAlike} from "~/app/three/drawAlike";
import {part, setDrawsWith} from "~/app/playStats";
import {giveUp, isPhone, isWebGLForced, savesMemory, stopDrawing} from "~/app/three/engineChoice";
import ControlsSystem from "~/app/systems/ControlsSystem";
import {SkyUniforms, ThreePart, ThreeParts} from "~/app/three/parts";
import {markSites} from "~/app/three/landmarks";
import {canMark, leaveMark, paintLandLast} from "~/app/three/seenOnce";
import timing, {countEvent, measure} from "~/app/three/timing";
import GpuClock from "~/app/three/gpuClock";
import {FringeFlag, getGroundRuns, GroundKind, GroundRun} from "~/app/three/projectedRuns";
import {ProjectedTextures} from "~/lib/tile-processing/tile3d/textures";
import resources from '~/resources/resources.json';
import type {ResourceJSON} from "~/app/world/ResourceLoader";
import libraryTextures from '~/resources/libraryTextures.json';
import type {GroundSource} from "~/lib/tile-processing/tile3d/groundMaterials";
import TilePages, {Ground, Lot} from "~/app/three/TilePages";
import {Tuning} from "~/lib/game/tuning";
import {updateMaterialScale} from "~/app/three/materialScale";
import {isDebugMode} from "~/app/debug";
import {device, DeviceNames} from "~/app/device";
import {covers, gamePace, isPaced} from "~/app/framePace";
import startRecord from "~/app/startRecord";
import lossRecord from "~/app/lossRecord";
import {setHighlight} from "~/app/three/materialPick";
import {pickMode} from "~/app/three/pickMode";
import getBitmapTexture from "~/app/three/bitmapTexture";
import {findByTerrain, findByTextureId, getTextureUses, TextureUse} from "~/app/three/groundCatalog";
import {findTriangle, findVertex, groundKindAt} from "~/app/three/groundSample";
import {
	getHousePieces, GroundLayout, GroundRing, HouseLayout, Nobody, packGround, packHouses, WaterLayout
} from "~/app/three/vertexPacking";
import {
	createHouseGeometry, createInstanceGeometry, createPackedGeometry, createTerrainGeometry, setInstances
} from "~/app/three/geometry";

/** Of the map at once */
const MostTiles = 255;
/** Graphics cards count in floats: far from the origin everything would shake. Meters from the pivot before it moves along */
const PivotReach = 2000;
/** Instances are chosen again after this many meters, this much turning (of the view direction) or this many milliseconds */
const ChooseMeters = 3;
const ChooseTurn = 0.03;
/** They are gathered from the tiles again only after so much turning, which takes four times as long as asking who sees them */
const GatherTurn = 0.2;
const ChooseEvery = 500;
/** When a tile has come: several come right after each other, and each time takes long */
const ChooseTileEvery = 250;
/** Things this far outside the view are still there: their shadows reach into it, and the next turn of the head */
const ViewMargin = 120;
/** Seconds to change to the lens of a person on foot, and back */
const LongLensSeconds = 0.5;

/** An engine that has not started by then, or fails before then, hands over to the light picture (`giveUp`). Milliseconds */
const StartTime = 30000;
/** A phone builds shaders more slowly, and slow is not broken */
const PhoneStartTime = 90000;
/** Around the box of the houses, for the ground of the tile: how far below and above, meters */
const GroundDepth = 100;
const GroundHeight = 4000;
/** The corners of the picture are farther away than its middle */
const CornerReach = 1.4;
/** A shadow reaches this far out of the thing that throws it, at the most. Meters */
const ShadowLength = 120;
/** Lie on the ground or are thinner than a pixel of the shadow map: nobody misses their shadows, and each cascade draws them again */
const WithoutShadow = ['shrubbery', 'flowerPot', 'wire'];

/** Meters. White lines and fences are thinner than a pixel from there on, whatever way they lie */
const PaintReach = 1200;
const FenceReach = 2000;
/** A patch of the ground of so many meters that is less than that many pixels high in the picture need not be there: roads, fields and ponds look like the land */
const GroundPatch = 60;
const LeastPixels = 0.75;
/** A house that looks smaller than this is lost in the distance. From above one also sees its roof, so many meters deep */
const LeastHousePixels = 2;
const RoofDepth = 12;

/** Phones with a lighter picture (#843): plants in groves stand farther apart from there on, until they are flat (#994). Meters */
const SparseFrom: Record<string, number> = {betelPalm: 100};

/** Cars and scooters, and who rides them: they lean with the road */
const OnWheels = /^(scooter\d|street_(car|parked|ridden|far|rider))/;

/** For what need not be there at once: milliseconds in each frame, and at the most in a slow one */
const WorkTime = 4;
const WorkTimeMost = 40;
/** With fewer frames each does a bit more, so that the town is there as soon as before (#843) */
const WorkTimePaced = 6;
const PartNames = ThreeParts.map(([name]) => `零件・${name}`);

/** Long enough to tell whether the page or the graphics card is slow */
const LoadSeconds = 3;

/** Long enough for the nearest shadow map to be drawn anew at any quality */
const SampleFrames = 4;

const LandPictures = [
	'concreteDiffuse', 'concreteNormal', 'weedySoilDiffuse', 'weedySoilNormal', 'weedsDiffuse', 'forestFloorDiffuse', 'gravelDiffuse',
	'cliffRockDiffuse', 'rockLayeredDiffuse'
];

/** What ?debug tells of a spot of the ground (#458) */
export interface GroundInfo {
	name: string;
	places: string[];
	textures: (TextureUse & {file: string})[];
	/** The map object there, and which of the three picked the material (#460) */
	source: GroundSource;
}

/** The file of the parts library that is drawn for a name of resources.json */
function getLibraryFile(name: string): string {
	const {url} = (resources as ResourceJSON)[name];

	return (libraryTextures.files as Record<string, string>)[url] ?? url;
}

/** A tile in the picture. Its houses and its ground lie in the pages all tiles share, see `TilePages` */
interface TileMeshes {
	/** What the parts have added */
	group: any;
	owner: Ground;
	houses: Lot | null;
	ground: {pages: TilePages; lot: Lot}[];
	interior: any;
	interiorSource: object;
	box: any;
	/** The box of the houses is known, that of the ground is not: they are not seen by the same */
	houseOwner: Ground;
	houseBox: any;
	/** The lowest and the highest place of the land, once it is known */
	land?: [low: number, high: number] | null;
	/** ?debug only: the ground as the tile gave it, to tell which map object a spot is from (#460) */
	origins?: Pick<Tile3DBuffersProjected, 'positionBuffer' | 'textureIdBuffer' | 'sources'>;
}

interface InstanceMesh {
	mesh: any;
	model: object;
	instances: Float32Array;
	structure: InstanceStructure;
	/** Who sees which of them */
	sorted: SortedInstances;
	/** `ThreeRenderSystem.choice` when they were sorted */
	choice: number;
	/** Is drawn until this one is ready */
	previous: any;
	/** Throws the shadow of a model with too many triangles for that: the same places, a simpler model */
	stand: any;
	standModel: object;
	/** What it was made from */
	standSorted: SortedInstances;
}

/** Draws the map with three.js, on WebGPU or, where there is none, WebGL2. See docs/engine-three.md */
export default class ThreeRenderSystem extends System {
	public renderer: any;
	private isReady: boolean = false;
	public readonly scene: any = new THREE.Scene();
	public readonly camera: any = new THREE.PerspectiveCamera();
	public readonly world: any = new THREE.Group();
	private parts: ThreePart[] = [];
	public readonly pivot: Vec2 = new Vec2(Infinity, Infinity);
	public readonly view: ViewUniforms = createViewUniforms(FineRings + Config.TerrainRingCount);
	private light: MapLight;
	private readonly isZombie: boolean = isZombieView(location.search);
	/** 0 the usual lens, 1 the long one */
	private longLens: number = 0;
	public shadows: any = null;
	private lensKey: string = '';
	private frame: number = 0;
	/** The shadow maps were given back while the page was behind (#1249) */
	private areShadowsGone: boolean = false;
	public heights: GroundHeights;
	public snow: SnowCover;
	public builtUp: BuiltUpLand;
	private tones: GroundTones;
	public readonly occupied: OccupiedGround = new OccupiedGround((tile, x, z) => this.isFloor(tile, x, z), work => this.work.add(function *() {
		work();
	}, {order: 0}));
	private pictures: PictureArray[] = [];
	public materials: MapMaterials;
	public quality: PictureQuality;
	private gpuClock: GpuClock;
	private shadowSize: number = 0;
	private shadowFar: number = 0;
	private shadowSetting: string = 'off';
	/** The numbers the shadows were set up with: new ones are a new object */
	private shadowTuning: object = null;
	/** What need not be there at once, a few milliseconds in each frame: tiles, pictures, heights. Lowest order first, meters from the camera */
	public readonly work: PartmoorBudget = Partmoor.createBudget();
	/** Nothing enters the scene before it is ready: `await warmup.prepare(mesh)` */
	public warmup: PartmoorWarmup;
	/** Those of the samples whose shadow shaders have not been built yet */
	private shadowSamples: any[] = [];
	private sampleFrames: number = 0;
	/** Tiles that are being made into meshes */
	private readonly building: Map<Tile, TileMeshes> = new Map();
	/** Houses and ground of all tiles. For the ground there is one for each kind and layer */
	private readonly groundPages: Map<string, TilePages> = new Map();
	/** One more each time the instances are chosen again */
	private choice: number = 0;
	/** The graphics card draws parts of a mesh, each camera its own (`drawParts.ts`); not on WebGL2 */
	private hasParts: boolean = false;
	private readonly shadowViews: ShadowViews = new ShadowViews();
	private housePages: TilePages = null;
	private readonly viewVolume: any = new THREE.Frustum();
	/** The ground around the camera, see `createRingGeometry` */
	private landMesh: any = null;
	private readonly viewMatrix: any = new THREE.Matrix4();
	/** Pixels of the page, kept from the last `resize` */
	private screenHeight: number = window.innerHeight;
	/** For a photo (#1405) */
	private isSharp: boolean = false;
	/** Of the screen's pixels, along each side; the quality may change them between two levels (#1464) */
	private pixels: number = 1;
	private pixelsPerRadian: number = 1;
	/** `PictureLevel.coarse` on a phone */
	private coarse: number = 1;
	private readonly tileBox: any = new THREE.Box3();
	private readonly tileCorner: any = new THREE.Vector3();
	private palette: any;
	private paletteVersion: number = -1;
	/** Things from the library by what their shader has to do; those with a picture bring it along */
	private readonly instanceMaterials: Map<string, any> = new Map();
	private readonly tiles: Map<Tile, TileMeshes> = new Map();
	private readonly instances: Map<InstancedObject, InstanceMesh> = new Map();
	/** Their shaders and pictures are there: a picture, or the material of what has none */
	private readonly ready: Set<any> = new Set();
	private readonly chosen = {x: Infinity, y: 0, z: 0, direction: new THREE.Vector3(), gathered: new THREE.Vector3(), time: 0, tiles: '', lens: ''};

	public postInit(): void {
		let patience = 0;
		const wait = (): void => {
			patience = window.setTimeout(() => {
				// behind another page nothing is drawn and no shader gets ready
				if (document.visibilityState === 'visible') {
					giveUp('it does not start');
				} else {
					wait();
				}
			}, isPhone() ? PhoneStartTime : StartTime);
		};

		wait();
		this.start().then(() => clearTimeout(patience)).catch(giveUp);
	}

	/** Errors that do not throw and would leave the screen black */
	private watchForFailure(): void {
		const startedAt = performance.now();
		const isStarting = (): boolean => performance.now() - startedAt < StartTime;
		const {onError} = this.renderer;

		this.renderer.onError = (info: any): void => {
			onError.call(this.renderer, info);
			startRecord.noteError(info);
			lossRecord.noteError(info);

			if (isStarting()) {
				giveUp(info);
			}
		};
		this.renderer.debug.onShaderError = (gl: any, program: any): void => {
			giveUp(gl.getProgramInfoLog(program));
		};
		this.renderer.onDeviceLost = (info: unknown): void => {
			this.isReady = false;
			stopDrawing(info);
		};
	}

	private async start(): Promise<void> {
		markSites();
		const canvas = <HTMLCanvasElement>document.getElementById('canvas');

		// Before anything is waited for: what nobody has asked for by then is not downloaded with the rest
		this.createPictures();

		// Fetched while the graphics card gets ready
		const outdoor = loadOutdoor();

		this.renderer = new THREE.WebGPURenderer({
			canvas,
			antialias: true,
			// from 5 cm in front of the eyes to 100 km away
			reversedDepthBuffer: true,
			powerPreference: 'high-performance',
			forceWebGL: isWebGLForced(location.search)
		});
		// Asks for WebGPU and takes WebGL2 when there is none
		await this.renderer.init();
		setDrawsWith((<any>this.renderer.backend).isWebGPUBackend ? 'webgpu' : 'webgl');
		this.watchForFailure();
		this.hasParts = installDrawParts(this.renderer);
		// before `installDrawAlike`, which keeps the function that draws one mesh: what is left for the next frame leads nobody
		spreadShaders(this.renderer);
		installDrawAlike(this.renderer);
		Partmoor.keepShaders(this.renderer);
		Partmoor.sendChangedAttributes(this.renderer.backend);
		Partmoor.sendChangedNumbers(this.renderer.backend);
		prepareCamera(this.camera);

		this.renderer.info.autoReset = false;
		// Model and view are multiplied before they get to the graphics card, which would lose the centimeters
		this.renderer.highPrecision = true;
		this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 0.92;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;

		this.light = new MapLight(this.renderer, this.scene, this.camera, await outdoor);
		this.light.listenToSettings(this.systemManager);
		this.light.getShadows = (): any[] => this.shadows?.lights.map(({shadow}: any) => shadow) ?? [];
		this.createTerrain();
		setWaterRenderer(this.renderer);
		this.scene.add(this.world);
		this.listenToSettings();
		this.resize();
		window.addEventListener('resize', () => this.resize());
		// Shaders for what arrives are put together in a callback between two frames: its time has a name too (#598)
		const compileAsync = this.renderer.compileAsync.bind(this.renderer);
		this.renderer.compileAsync = (...all: unknown[]): Promise<void> => measure('編著色器', () => compileAsync(...all));
		this.warmup = Partmoor.createWarmup(THREE, {
			renderer: this.renderer, scene: this.scene, camera: this.camera, target: () => this.light.target
		});
		this.parts = ThreeParts.map(([, create]) => create(this));
		// The ground and the sky: until they are there nothing can be seen. The rest is built while the player looks around
		await this.warmup.prepare(this.scene);
		this.createSamples();
		Partmoor.buildShadersBeside(this.renderer);
		this.isReady = true;
		part('shaders');
		startRecord.reach('引擎好了', `${this.backendName} 裝置記憶體${DeviceNames[device]}`);

		timing.renderer = this.renderer;
		lossRecord.watch(this.renderer);
		restBehind({
			getRenderer: () => this.isReady ? this.renderer : null,
			getTarget: () => this.light.target,
			getShadows: () => this.light.getShadows(),
			redrawShadows: () => {
				this.areShadowsGone = true;
			}
		});
		this.gpuClock = new GpuClock(this.renderer);

		console.log(`three.js r${THREE.REVISION}, ${this.backendName}`);
	}

	/** Null where `paintLandLast` draws it in two goes, which know no openings */
	public get openableLand(): any {
		return canMark(this.renderer) ? null : this.landMesh;
	}

	private get backendName(): string {
		return this.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
	}

	/** For the frame meter */
	public get note(): string {
		if (!this.isReady) {
			return 'three';
		}

		return `three r${THREE.REVISION} ${this.backendName}`;
	}

	/** Tiles and pictures are still being made, a bit in every frame */
	public get isBuilding(): boolean {
		return !this.isReady || this.work.size > 0 || this.warmup.busy;
	}

	/** How far a loaded tile is on its way into the picture, 1 when its houses and ground are there (#734) */
	public shownShare(tile: Tile): number {
		const meshes = this.tiles.get(tile);

		if (!meshes) {
			return 0.4;
		}

		return meshes.group.children.length === 0 || meshes.group.parent === this.scene ? 1 : 0.7;
	}

	/** ?debug (#458): the material of the ground seen at a point of the screen, and all ground of it lights up */
	public pickGround(clientX: number, clientY: number): GroundInfo | null {
		const controls = this.systemManager.getSystem(ControlsSystem);
		// the picture is taken with a longer lens than the controls know of
		const {camera: eyes} = this.systemManager.getSystem(SceneSystem).objects;
		const scale = Math.tan(this.camera.fov * Math.PI / 360) / Math.tan(eyes.effectiveFov * Math.PI / 360);
		const middle = [window.innerWidth / 2, window.innerHeight / 2];
		const point = controls.pickGround(
			middle[0] + (clientX - middle[0]) * scale,
			middle[1] + (clientY - middle[1]) * scale
		);

		if (!point) {
			return null;
		}

		const spot = this.getGroundSpot(point.x, point.z);

		if (!spot?.material) {
			return null;
		}

		const {material, source} = spot;

		setHighlight(material);

		return {
			name: material.name,
			places: material.places,
			source,
			textures: getTextureUses(material).map(use => ({...use, file: getLibraryFile(use.texture)}))
		};
	}

	public clearGroundPick(): void {
		setHighlight(null);
	}

	private getGroundSpot(x: number, z: number): {material: ReturnType<typeof findByTextureId>; source: GroundSource} | null {
		const nobody: GroundSource = {object: null, choice: 'default'};
		for (const [tile, {ground, origins}] of this.tiles) {
			const north = (x - tile.position.x) / Config.TileSize;
			const east = (z - tile.position.z) / Config.TileSize;

			if (north < 0 || north >= 1 || east < 0 || east >= 1) {
				continue;
			}

			const arrays = ground.map(({pages, lot}) => pages.getPiece(lot));
			const heights = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider;
			const height = (dx: number, dz: number): number => heights.getHeightGlobalInterpolated(x + dx, z + dz, true) ?? 0;
			// The ragged edge of an area is there only in its middle, see `isOutsideFringe`; a shore only on the water side of its bank
			const hit = findTriangle(arrays, x - tile.position.x, z - tile.position.z,
				(id, u) => id === ProjectedTextures.Shore ? u > 0 : id < FringeFlag || Math.abs(u * 2 - 1) < 0.5, height(0, 0));

			if (hit) {
				// What stands above the ground (kerbs, dividers) is laid by the game
				const vertex = !origins || hit.height > 0.05 ? -1 : findVertex(
					origins.positionBuffer, origins.textureIdBuffer, hit.id, x - tile.position.x, z - tile.position.z
				);
				const source = origins?.sources?.find(({start, count}) => vertex >= start && vertex < start + count);

				return {material: findByTextureId(hit.id), source: source ?? nobody};
			}

			const slope = Math.hypot(height(2, 0) - height(-2, 0), height(0, 2) - height(0, -2)) / 4;
			const {x: offsetX, y: offsetZ} = this.view.patternOffset.value;
			const usage = this.builtUp.getUsage(tile, north, east);
			const bare = Math.max(getRockShare(x, z, height(0, 0), slope, usage), this.snow.getAmount(x, z));

			return {material: findByTerrain(groundKindAt(
				x - this.pivot.x + offsetX, z - this.pivot.y + offsetZ,
				usage, slope, this.builtUp.getRoom(tile, north, east) ?? 0, bare
			)), source: nobody};
		}

		return null;
	}

	private createPictures(): void {
		if (isDebugMode) {
			pickMode.renderer = this;
		}

		const phone = isPhone();
		const size = phone ? 256 : 512;
		const anisotropy = phone ? 4 : 8;
		const houses = new PictureArray(ExtrudedLayers, 4, size, anisotropy, true, this.work, true);
		const nearHouses = new PictureArray(NearPictures, 3, phone ? 512 : 1024, anisotropy, true, this.work);
		// Seen from nearer than any other picture. After a start that failed as little as possible (#1464)
		const kept = phone && startRecord.isLight ? 'weak' : device;
		const paving = GroundPictures.paving[kept];
		const ground = new PictureArray(ProjectedLayers, 3, paving, anisotropy, true, this.work, true);
		const land = new PictureArray(LandPictures, 1, GroundPictures.land[kept], 4, false, this.work);
		const grass = new PictureArray(['genericTerrainColor', 'genericTerrainNormal'], 1, size * 2, 4, false, this.work);
		const trees = new PictureArray(TreePictures, 1, size, anisotropy, false, this.work);
		const water = createWaterPicture();

		const {data, size: side} = ModelPalette.image;
		this.palette = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
		this.palette.minFilter = this.palette.magFilter = THREE.NearestFilter;

		this.pictures = [houses, nearHouses, ground, land, grass, trees];
		this.heights = new GroundHeights(this.systemManager.getSystem(TerrainSystem), Config.TerrainRingCount, this.work);
		this.snow = new SnowCover(this.systemManager.getSystem(TerrainSystem), this.work);
		this.builtUp = new BuiltUpLand();
		this.tones = new GroundTones(this.work);
		this.materials = new MapMaterials(
			this.view, {houses, nearHouses, ground, land, grass, trees, water}, this.heights, this.builtUp, this.snow, this.tones, this.palette, () => this.sky
		);
	}

	/** Most of the materials wait for the first tile, which takes a second or more to arrive: time enough to build their shaders */
	private createSamples(): void {
		const {house, surface, road, water, paint, fence, tree, wire} = this.materials;
		const corners = 3;
		const flat = {
			positionBuffer: new Float32Array(corners * 3),
			normalBuffer: new Float32Array(corners * 3),
			uvBuffer: new Float32Array(corners * 2),
			textureIdBuffer: new Uint8Array(corners),
			colorBuffer: new Uint8Array(corners * 3),
			boundingBox: {minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0}
		};
		const model = ModelManager.getEmptyModel('wire');
		const run = {kind: GroundKind.Surface, start: 0, count: corners};
		const ground = createPackedGeometry(packGround(flat, run), GroundLayout);
		const river = createPackedGeometry(packGround(flat, {...run, kind: GroundKind.Water}), WaterLayout);
		const instance = (structure: InstanceStructure): any => {
			const geometry = createInstanceGeometry(model, structure, 1);

			geometry.instanceCount = 1;

			return geometry;
		};

		const createSample = (geometry: any, material: any, castShadow: boolean = false): any => {
			const mesh = new THREE.Mesh(geometry, material);

			mesh.frustumCulled = false;
			mesh.receiveShadow = true;
			mesh.castShadow = castShadow;

			return mesh;
		};

		// The first tile does not wait for these: the town would come seconds later on a slow phone (#598)
		this.prepareSamples([
			createSample(createHouseGeometry(flat as Tile3DBuffersExtruded, true), house, true),
			...[surface, road, paint].map(material => createSample(ground, material)),
			createSample(river, water),
			createSample(ground, fence, true)
		]);
		this.prepareSamples([
			createSample(instance(InstanceStructure.Tree), tree, true),
			...[false, true].map(isOnWheels => createSample(
				instance(InstanceStructure.Generic), this.getInstanceMaterial(null, InstanceStructure.Generic, isOnWheels), true
			)),
			createSample(instance(InstanceStructure.Generic), this.materials.townhouse, true),
			createSample(instance(InstanceStructure.Advanced), wire)
		]);
	}

	/** They stay, unseen: a shader that nobody uses any more is thrown away */
	private async prepareSamples(meshes: any[]): Promise<void> {
		const samples = new THREE.Group();

		samples.add(...meshes);
		await this.warmup.prepare(samples);
		this.scene.add(samples);

		for (const mesh of meshes) {
			mesh.visible = false;
			this.ready.add(mesh.material);
		}

		this.shadowSamples.push(...meshes.filter(mesh => mesh.castShadow));
	}

	/** The shaders of the shadow maps are only built when something is drawn into one: one sample in every few frames */
	private castSampleShadows(): void {
		const [sample] = this.shadowSamples;

		if (!sample) {
			return;
		}

		if (!sample.visible) {
			sample.visible = true;
			this.sampleFrames = SampleFrames;
		} else if (--this.sampleFrames === 0) {
			sample.visible = false;
			this.shadowSamples.shift();
		}
	}

	private createTerrain(): void {
		const mesh = new THREE.Mesh(createTerrainGeometry(FineRings + Config.TerrainRingCount), this.materials.terrain);

		mesh.name = 'land';
		mesh.frustumCulled = false;
		mesh.receiveShadow = true;
		// after what hides it
		mesh.renderOrder = 1;
		this.scene.add(mesh);
		this.landMesh = mesh;

		if (canMark(this.renderer)) {
			const {surface, road, water, paint, landPosition} = this.materials;

			this.renderer.stencil = true;
			[surface, road, water, paint].forEach(leaveMark);
			this.scene.add(paintLandLast(mesh, landPosition));
		}
	}

	/** Of the ground only what is in front of the camera (#843) */
	private chooseLand(): void {
		if (!this.hasParts) {
			return;
		}

		const {userData} = this.landMesh.geometry;

		(userData.parts ??= {}).ranges = findSeenLand(
			userData.blocks, this.view.ringOrigins.array.map(({x, y}: any) => ({x, z: y})), this.heights.cellSizes,
			this.viewVolume.planes.slice(0, 4).map(({normal, constant}: any) => [normal.x, normal.y, normal.z, constant])
		);
	}

	private listenToSettings(): void {
		const {settings} = this.systemManager.getSystem(SettingsSystem);

		settings.onChange('terrainHeight', ({statusValue}) => this.heights.setEnabled(statusValue === 'on'), true);
		settings.onChange('shadows', ({statusValue}) => this.setShadows(statusValue), true);
		this.quality = new PictureQuality(settings, undefined, () => {
			const {code, gpu} = timing.recent(LoadSeconds);

			return {code, card: gpu};
		});
		this.quality.onChange((_, index) => {
			this.light.setQuality(index);
			setWaterQuality(index);
			this.applyQuality();
		});
	}

	private setShadows(quality: string): void {
		this.shadows?.dispose();
		this.shadows = null;
		this.lensKey = '';
		this.shadowSetting = quality;
		this.sun.castShadow = quality !== 'off';

		if (quality === 'off') {
			return;
		}

		this.tuneShadows();
		this.sun.shadow.mapSize.set(this.shadowSize, this.shadowSize);
		this.sun.shadow.camera.near = 1;
		this.sun.shadow.camera.far = 6000;
		this.shadows = new CSMShadowNode(this.sun, {cascades: isPhone() ? 2 : 3, maxFar: this.shadowFar, mode: 'practical', lightMargin: 1000});
		this.shadows.fade = true;
		this.sun.shadow.shadowNode = this.shadows;
	}

	/** Without new shaders, so the config may come after the start (#448): `updateCamera` and `updateShadows` pass on distance and size */
	private tuneShadows(): void {
		this.shadowTuning = Tuning.light;
		this.shadowSize = getShadowSize(this.shadowSetting, isPhone());
		this.shadowFar = getShadowFar(isPhone());
		setShadowBias(this.sun.shadow, this.shadows?.lights.map(({shadow}: any) => shadow) ?? []);
		this.lensKey = '';
		// what throws a shadow is chosen again
		this.chosen.x = Infinity;
	}

	/** All of it without new shaders: the maps change their size, not their number */
	private applyQuality(): void {
		const {houseReach, nearReach, coarse, mapReach, furnitureReach} = this.quality.level;

		this.resize();
		this.lensKey = '';
		// everything is chosen again
		this.chosen.x = Infinity;
		this.systemManager.getSystem(SceneSystem).houseReach = houseReach;
		this.systemManager.getSystem(FittingsSystem).share = houseReach;

		if (savesMemory) {
			this.coarse = coarse;
			this.systemManager.getSystem(FurnitureSystem).reach = furnitureReach;
			this.systemManager.getSystem(SceneSystem).nearReach = nearReach;
			this.systemManager.getSystem(TileSystem).mapReach = mapReach;
		}
	}

	private resize(): void {
		// A phone has three, half of them is a fair middle
		this.isSharp = photoFrame.isSharp;
		this.pixels = this.quality.pixels;
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * (this.isSharp ? 1 : this.pixels));
		this.screenHeight = window.innerHeight;
		this.renderer.setSize(window.innerWidth, this.screenHeight, false);
	}

	public update(deltaTime: number): void {
		if (!this.isReady) {
			return;
		}

		try {
			this.draw(deltaTime);
		} catch (e) {
			this.isReady = false;
			giveUp(e);
		}
	}

	private draw(deltaTime: number): void {
		if (photoFrame.isSharp !== this.isSharp || this.quality.pixels !== this.pixels) {
			this.resize();
		}

		const now = performance.now();

		// Behind the home page nothing is drawn: at its few frames there is nothing to learn (#843)
		if (!isPaced || !Menu.open) {
			this.quality.tick(now, this.work.size > 0 || this.warmup.busy, isPaced ? gamePace : null);
		}

		this.updatePivot();

		if (this.shadowTuning !== Tuning.light) {
			this.tuneShadows();
		}

		this.updateCamera(deltaTime);
		weather.update(deltaTime);
		this.view.wetness.value = weather.roads;
		this.light.update(this.systemManager, this.camera.position);
		this.shadowViews.update(this.shadows, this.light.sun, this.camera);
		this.view.sun.value.copy(this.light.sun.position).sub(this.light.sun.target.position).normalize();
		this.view.sunlit.value = this.light.sunlit;
		this.view.windowLight.value = this.systemManager.getSystem(MapTimeSystem).windowLightThreshold;
		this.view.windowGlow.value = Tuning.light.windowGlow;
		// The power is cut: no window is lit and no town glows on the walls (#584)
		this.view.windowLit.value = StreetPower.isOn ? Tuning.light.windowLit : 0;
		this.view.wallNight.value = StreetPower.isOn ? Tuning.light.wallNight : 0;
		this.view.glassGlow.value = Tuning.light.glassGlow;
		updateMaterialScale();
		measure('地面', () => this.updateGround(now));
		// a tenth of a slow frame is not felt either, and what is missing gets there sooner
		// A tile that left this frame has no buffers: forget its half-done build before it takes another step
		for (const tile of this.building.keys()) {
			if (tile.disposed) {
				this.work.drop(tile);
			}
		}

		measure('補東西', () => this.work.run(Math.max(isPaced ? WorkTimePaced : WorkTime, Math.min(deltaTime * 100, WorkTimeMost))));
		this.pictures.forEach(picture => picture.update(now, !this.renderer.backend.isWebGPUBackend));
		measure('圖磚', () => this.updateTiles());
		measure('挑選', () => this.updateInstances(now));
		measure('零件', () => this.parts.forEach((part, i) => part.update && measure(PartNames[i], () => part.update(deltaTime))));

		this.renderer.info.reset();

		// On a phone what lies under a panel is drawn seldom or not at all, the canvas keeps its last picture (#843)
		if (isPaced && !covers.wantsPicture()) {
			return;
		}

		this.castSampleShadows();
		this.updateShadows();
		this.gpuClock.around(now, () => measure('畫圖', () => this.drawPicture()));
	}

	private drawPicture(): void {
		// With the flat map over everything there is nothing to see of the town
		if (Menu.open) {
			// the home page covers the town: no need to draw it yet
		} else if (this.mapShare < 1) {
			this.light.draw();
			this.areShadowsGone = false;
		} else {
			this.renderer.clear();
		}

		this.renderer.autoClear = false;

		for (const part of this.parts) {
			part.draw?.();
		}

		this.renderer.autoClear = true;
	}

	public get sun(): any {
		return this.light.sun;
	}

	public get skyLight(): any {
		return this.light.skyLight;
	}

	public get sky(): SkyUniforms {
		return this.light.sky;
	}

	/** How much of the picture is the flat map, 0 to 1 */
	public get mapShare(): number {
		const controls = this.systemManager.getSystem(ControlsSystem);

		return controls.isSlippyMapVisible ? Math.min(1, controls.slippyMapAndTilesFactor) : 0;
	}

	private updatePivot(): void {
		const {x, z} = this.systemManager.getSystem(SceneSystem).objects.camera.position;

		if (Math.max(Math.abs(x - this.pivot.x), Math.abs(z - this.pivot.y)) < PivotReach) {
			return;
		}

		this.pivot.set(Math.round(x / Config.TileSize) * Config.TileSize, Math.round(z / Config.TileSize) * Config.TileSize);
		this.view.patternOffset.value.set(this.pivot.x % PatternSize, this.pivot.y % PatternSize);
		this.view.harbourOffset.value.set(toHarbourPattern(this.view.patternOffset.value.x), toHarbourPattern(this.view.patternOffset.value.y));
		this.world.position.set(-this.pivot.x, 0, -this.pivot.y);
		this.chosen.x = Infinity;

		for (const [tile, {group}] of this.tiles) {
			this.placeTile(tile, group);
		}

		for (const pages of this.groundPages.values()) {
			pages.setPivot(this.pivot.x, this.pivot.y);
		}
	}

	private updateCamera(deltaTime: number): void {
		const {camera: source} = this.systemManager.getSystem(SceneSystem).objects;
		const {camera} = this;
		const {x, y, z} = source.position;

		camera.matrix.fromArray(source.matrixWorld.values);
		camera.matrix.decompose(camera.position, camera.quaternion, camera.scale);
		camera.position.set(x - this.pivot.x, y, z - this.pivot.y);
		// two wheels lean into the bend, and the rider's head with them (#321)
		camera.rotateZ(-getRiderTilt(this.systemManager.getSystem(ControlsSystem)));

		// A living person on foot; a phone held upright shows little of the street as it is
		const controls = this.systemManager.getSystem(ControlsSystem);
		const isLong = controls.walkState === 'walking' && !controls.ride && source.aspect > 1 && !this.isZombie;

		this.longLens = THREE.MathUtils.clamp(this.longLens + (isLong ? 1 : -1) * deltaTime / LongLensSeconds, 0, 1);

		const fov = getLongLensFov(source.effectiveFov, THREE.MathUtils.smoothstep(this.longLens, 0, 1));
		const key = [fov, source.aspect, source.near].join();

		if (key !== this.lensKey) {
			this.lensKey = key;
			camera.fov = fov;
			camera.aspect = source.aspect;
			camera.near = source.near;
			camera.far = source.far;
			camera.updateProjectionMatrix();

			if (this.shadows) {
				this.shadows.maxFar = this.shadowFar * this.quality.level.shadowReach;
				this.shadows.updateFrustums();
			}
		}

		camera.updateMatrixWorld();
		this.view.camera.value.set(camera.position.x, camera.position.z);
	}

	/** At the best, the nearest shadows are drawn anew in every frame, the next ones in every second, the farthest in every fourth */
	private updateShadows(): void {
		const {shadowDivider, shadowEvery} = this.quality.level;
		const size = Math.round(this.shadowSize / shadowDivider);

		++this.frame;

		this.shadows?.lights.forEach(({shadow}: any, i: number) => {
			const every = shadowEvery * 2 ** i;
			const isResized = shadow.mapSize.width !== size;

			if (isResized) {
				shadow.mapSize.set(size, size);
			}

			// The first time there is nothing to keep
			prepareShadowCamera(shadow.camera, i);
			shadow.autoUpdate = shadow.map === null;
			// never two of them in one frame, but for the nearest
			shadow.needsUpdate = isResized || this.areShadowsGone || this.frame % every === every >> 1;
		});
	}

	private updateGround(now: number): void {
		const terrainSystem = this.systemManager.getSystem(TerrainSystem);
		const {terrain, camera} = this.systemManager.getSystem(SceneSystem).objects;
		const {maskOrigin} = terrainSystem;
		const corner = MathUtils.tile2meters(maskOrigin.x, maskOrigin.y);

		this.heights.update(terrain, camera.position, now);
		this.heights.origins.forEach(({x, z}, i) => {
			this.view.ringOrigins.array[i].set(x - this.pivot.x, z - this.pivot.y);
		});
		this.view.mapCorner.value.set(corner.x - this.pivot.x, corner.y - this.pivot.y);
		this.view.time.value = now / 1000 % 3600;
		this.builtUp.updateMap(maskOrigin.x, maskOrigin.y);
		this.tones.update(camera.position, this.pivot, now);
	}

	private placeTile(tile: Tile, group: any): void {
		group.position.set(tile.position.x - this.pivot.x, 0, tile.position.z - this.pivot.y);
		group.updateMatrixWorld(true);
	}

	private updateTiles(): void {
		const current = new Set(this.systemManager.getSystem(SceneSystem).objects.tiles);

		for (const [tile, meshes] of this.tiles) {
			if (!current.has(tile)) {
				this.removeTile(tile, meshes);
			}
		}

		for (const [tile, meshes] of this.building) {
			if (!current.has(tile)) {
				this.building.delete(tile);
				this.work.drop(tile);
				this.freeTile(tile, meshes);
			}
		}

		for (const tile of current) {
			const meshes = this.tiles.get(tile);

			if (!meshes) {
				// The buffers arrive some time after the tile
				if (tile.extrudedMesh && !this.building.has(tile) && this.tiles.size + this.building.size < MostTiles) {
					this.startTile(tile);
				}

				continue;
			}

			for (const {start, size, value} of tile.extrudedMesh.takeDisplayBufferPatches()) {
				this.getHousePages().patch(meshes.houses, 'paint', 3, start, size, value === Nobody ? Nobody : 0);
			}

			if (meshes.interiorSource !== (tile.interiorMesh ?? null)) {
				this.updateInterior(tile, meshes);
			}
		}

		this.updateLand();
	}

	/** Which ring of the ground every tile lies on, and who sees it: the picture and each shadow map */
	private updateLand(): void {
		const {x, z} = this.camera.position;
		const reaches = this.getShadowReaches();

		this.updatePixelsPerRadian();
		this.viewVolume.setFromProjectionMatrix(
			this.viewMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
			this.camera.coordinateSystem, this.camera.reversedDepth
		);
		this.chooseLand();

		for (const [tile, meshes] of this.tiles) {
			const {owner, ground, box, houseOwner, houseBox, interior} = meshes;
			const land = meshes.land ??= this.getLand(tile);
			const [left, top] = [tile.position.x - this.pivot.x, tile.position.z - this.pivot.y];
			const middle = Config.TileSize / 2;
			const ring = this.heights.getRing(tile.position.x + middle, tile.position.z + middle, Config.TileSize);
			const distance = Math.hypot(left + middle - x, top + middle - z) - Config.TileSize * Math.SQRT1_2;
			let views = 0;

			// what lies on the ground takes its height there, so the box is only sure from the side
			this.tileBox.copy(box).translate(this.tileCorner.set(left, 0, top));

			if (this.viewVolume.intersectsBox(this.tileBox)) {
				views = 1;
			}

			owner.distance = distance;
			owner.isFlat = distance > 0 && this.isLine(land, distance);
			owner.isFar = this.heights.isBeyondFine(tile.position.x + middle, tile.position.z + middle, Config.TileSize);

			reaches.forEach((reach, i) => {
				if (distance < reach) {
					views |= 2 << i;
				}
			});

			owner.views = views;

			this.tileBox.copy(houseBox).translate(this.tileCorner.set(left, 0, top));
			houseOwner.views = (this.viewVolume.intersectsBox(this.tileBox) ? 1 : 0) | this.shadowViews.getMapsOfBox(this.tileBox);
			houseOwner.leastHeight = distance > 0 ? this.getLeastHeight(land, distance) : 0;

			if (interior) {
				setViews(interior, houseOwner.views);
			}

			// -1: too far for the ground to be drawn, the houses are
			if (owner.ring !== ring) {
				owner.ring = ring;
				ground.forEach(({pages, lot}) => pages.updateRing(lot));
			}
		}

		for (const pages of this.groundPages.values()) {
			pages.update();
		}
	}

	/** The lowest and the highest place of a tile, null while the heights have not come */
	private getLand({position}: Tile): [low: number, high: number] | null {
		const {terrainHeightProvider} = this.systemManager.getSystem(TerrainSystem);
		const steps = [0, 0.25, 0.5, 0.75, 1].map(share => share * Config.TileSize);
		const heights = steps.flatMap(dx => steps.map(dz => terrainHeightProvider.getLandHeight(position.x + dx, position.z + dz, true)));

		return heights.includes(null) ? null : [Math.min(...heights), Math.max(...heights)];
	}

	/** How much of this land one sees from above, 0 to 1: 0 is from the side */
	private getTilt(land: [number, number] | null, distance: number): number {
		if (!land) {
			return 1;
		}

		const [low, high] = land;
		const {y} = this.camera.position;
		const above = Math.max(Math.abs(y - low), Math.abs(y - high)) / distance;

		// a slope may face the camera
		return Math.min(1, above + (high - low) / Config.TileSize);
	}

	/** Whether nothing that lies on this land is as high as a pixel */
	private isLine(land: [number, number] | null, distance: number): boolean {
		return GroundPatch * this.getTilt(land, distance) / distance * this.pixelsPerRadian < LeastPixels * this.coarse;
	}

	/** Of the houses that can be seen from here. Whole meters: it changes seldom */
	private getLeastHeight(land: [number, number] | null, distance: number): number {
		return Math.max(0, Math.floor(LeastHousePixels * this.coarse * distance / this.pixelsPerRadian - RoofDepth * this.getTilt(land, distance)));
	}

	/** Asked for every tile in every frame. `innerHeight` would make the browser lay out its whole page there and then (#598) */
	private updatePixelsPerRadian(): void {
		this.pixelsPerRadian = this.screenHeight / 2 / Math.tan(this.camera.fov * Math.PI / 360);
	}

	/** Of the shadow maps, from the nearest: meters from the camera from which something can throw a shadow into it */
	private getShadowReaches(): number[] {
		return this.shadows?.breaks.map((end: number) => end * this.shadows.maxFar * CornerReach + ShadowLength) ?? [];
	}

	/** The bit in `Ground.views` */
	private getViewBit(camera: any): Views {
		const map = this.shadows?.lights.findIndex(({shadow}: any) => shadow.camera === camera) ?? -1;

		return map < 0 ? 1 : 2 << map;
	}

	/** Things on the ground lie on top of each other: `layer` 0 is drawn first, and all tiles share its pages */
	private getGroundPages(kind: GroundKind | 'fence', layer: number, isFar: boolean = false): TilePages {
		const key = `${kind},${layer}${isFar ? ',far' : ''}`;

		if (!this.groundPages.has(key)) {
			const material = kind === 'fence' ? this.materials.fence : {
				[GroundKind.Surface]: this.materials.surface,
				[GroundKind.Road]: this.materials.road,
				[GroundKind.Water]: this.materials.water,
				[GroundKind.Paint]: this.materials.paint
			}[kind];

			const pages = new TilePages(this.scene, {
				name: `ground ${key}`,
				material,
				layout: kind === GroundKind.Water ? WaterLayout : GroundLayout,
				ring: GroundRing,
				// after the ground
				renderOrder: kind === 'fence' ? 0 : 2 + layer,
				castShadow: kind === 'fence',
				reach: kind === 'fence' ? FenceReach : kind === GroundKind.Paint ? PaintReach : undefined,
				liesOnGround: kind !== 'fence',
				getView: camera => this.getViewBit(camera)
			});

			pages.setPivot(this.pivot.x, this.pivot.y);
			this.groundPages.set(key, pages);
		}

		return this.groundPages.get(key);
	}

	public wearSurface(material: any, x?: number, z?: number, reach?: number): void {
		for (const [key, pages] of this.groundPages) {
			// those far away are simpler, and never under anybody's feet
			if (key.startsWith(`${GroundKind.Surface},`) && !key.endsWith(',far')) {
				pages.wear(material, x, z, reach);
			}
		}
	}

	private getHousePages(): TilePages {
		if (!this.housePages) {
			this.housePages = new TilePages(this.scene, {
				name: 'houses',
				material: this.materials.house,
				layout: HouseLayout,
				castShadow: true,
				getView: camera => this.getViewBit(camera)
			});
			this.housePages.setPivot(this.pivot.x, this.pivot.y);
			// moves and is asked who sees it with the others
			this.groundPages.set('houses', this.housePages);
		}

		return this.housePages;
	}

	private startTile(tile: Tile): void {
		const {minX, minY, minZ, maxX, maxY, maxZ} = tile.extrudedMesh.data.boundingBox;
		const box = new THREE.Box3(
			new THREE.Vector3(Math.min(0, minX), Math.min(-GroundDepth, minY), Math.min(0, minZ)),
			new THREE.Vector3(Math.max(Config.TileSize, maxX), Math.max(GroundHeight, maxY), Math.max(Config.TileSize, maxZ))
		);
		const houseBox = new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
		const owner: Ground = {x: tile.position.x, z: tile.position.z, ring: -1, views: 0, distance: 0, isFlat: false, leastHeight: 0};
		const meshes: TileMeshes = {
			group: new THREE.Group(), owner: {...owner}, houseOwner: {...owner}, houses: null, ground: [], interior: null, interiorSource: null, box, houseBox
		};

		this.building.set(tile, meshes);
		this.work.add(() => this.buildTile(tile, meshes), {order: tile.distanceToCamera, key: tile});
	}

	/** Each step may be in another frame; the tile can go in between. Nobody sees it before the last one: its ring is -1 */
	private *buildTile(tile: Tile, meshes: TileMeshes): Generator<void> {
		const {group, owner, houseOwner} = meshes;
		const houses = tile.extrudedMesh.data;
		const count = houses.positionBuffer.length / 3;

		if (count > 0) {
			const packed = packHouses(houses);

			yield;

			const pieces = getHousePieces(houses);

			yield;
			meshes.houses = this.getHousePages().add(count, houseOwner, packed, pieces);
			yield;
		}

		const add = function *(pages: TilePages, data: Parameters<typeof packGround>[0], run: GroundRun, isFar?: boolean): Generator<void> {
			const packed = packGround(data, run);

			yield;
			meshes.ground.push({pages, lot: pages.add(run.count, owner, packed, undefined, isFar)});
		};
		// WebGL2 draws whole pages, where the two would lie in each other
		const [farGround, farFences] = [tile.projectedMesh, tile.huggingMesh].map(({data}) => this.hasParts && data.far || null);

		for (const [layer, run] of getGroundRuns(tile.projectedMesh.data.textureIdBuffer).entries()) {
			yield* add(this.getGroundPages(run.kind, layer), tile.projectedMesh.data, run, farGround ? false : undefined);
			yield;
		}

		// Views of the pages, no copies
		const ground = meshes.ground.map(({pages, lot}) => pages.getPiece(lot));
		const fences = tile.huggingMesh.data.textureIdBuffer.length;

		if (fences > 0) {
			yield* add(this.getGroundPages('fence', 0), tile.huggingMesh.data, {kind: GroundKind.Surface, start: 0, count: fences}, farFences ? false : undefined);
			yield;
		}

		for (const [layer, run] of farGround ? getGroundRuns(farGround.textureIdBuffer).entries() : []) {
			yield* add(this.getGroundPages(run.kind, layer, true), farGround, run, true);
			yield;
		}

		if (farFences?.textureIdBuffer.length > 0) {
			yield* add(this.getGroundPages('fence', 0, true), farFences, {kind: GroundKind.Surface, start: 0, count: farFences.textureIdBuffer.length}, true);
			yield;
		}

		if (isDebugMode) {
			const {positionBuffer, textureIdBuffer, sources} = tile.projectedMesh.data;
			meshes.origins = {positionBuffer, textureIdBuffer, sources};
		}

		tile.projectedMesh.release();
		tile.huggingMesh.release();
		yield* this.builtUp.add(tile);
		this.tones.add(tile);
		yield;

		this.occupied.add(tile, ground);
		this.parts.forEach(part => part.addTile?.(tile, group, ground));

		this.placeTile(tile, group);
		this.building.delete(tile);
		this.tiles.set(tile, meshes);
		countEvent('建圖磚');

		const ready = group.children.length > 0 ? this.warmup.prepare(group) : Promise.resolve();

		ready.then(() => {
			// it may have gone by now, or the origin has moved
			if (this.tiles.get(tile) === meshes) {
				this.placeTile(tile, group);
				this.scene.add(group);
			}
		});
	}

	/** The hollow houses around the walking person change as one mesh */
	private updateInterior(tile: Tile, meshes: TileMeshes): void {
		if (meshes.interior) {
			meshes.group.remove(meshes.interior);
			letGo(meshes.interior);
		}

		meshes.interiorSource = tile.interiorMesh ?? null;
		meshes.interior = null;

		if (tile.interiorMesh?.data.positionBuffer.length > 0) {
			meshes.interior = this.createHouseMesh(createHouseGeometry(tile.interiorMesh.data));
			meshes.group.add(meshes.interior);
			meshes.group.updateMatrixWorld(true);
		}
	}

	/** Lies in the group of its tile, which says where it stands */
	private createHouseMesh(geometry: any): any {
		const mesh = new THREE.Mesh(geometry, this.materials.house);

		mesh.name = 'houses';
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.matrixAutoUpdate = false;
		// `updateLand` knows better, three.js only sees a ball around the whole tile
		mesh.frustumCulled = false;

		return mesh;
	}

	/** A house stands there, or a shop with its pavement. There is none where nothing is built up */
	private isFloor(tile: Tile, localX: number, localZ: number): boolean {
		const {collision} = this.systemManager.getSystem(ControlsSystem);

		if (!collision || this.builtUp.getUsage(tile, localX / Config.TileSize, localZ / Config.TileSize) <= 0) {
			return false;
		}

		const [x, z] = [tile.position.x + localX, tile.position.z + localZ];

		return collision.getFloorHeight(x, z, this.heights.getHeightAt(x, z)) !== null || collision.getRoofHeight(x, z) !== null;
	}

	private removeTile(tile: Tile, meshes: TileMeshes): void {
		this.scene.remove(meshes.group);
		this.tiles.delete(tile);
		this.freeTile(tile, meshes);

		if (meshes.interior) {
			letGo(meshes.interior);
		}

		this.occupied.remove(tile);
		this.parts.forEach(part => part.removeTile?.(tile, meshes.group));
	}

	private freeTile(tile: Tile, {houses, ground}: TileMeshes): void {
		this.builtUp.remove(tile);
		this.tones.remove(tile);

		if (houses) {
			this.getHousePages().remove(houses);
		}

		for (const {pages, lot} of ground) {
			pages.remove(lot);
		}
	}

	private updateInstances(now: number): void {
		const {objects} = this.systemManager.getSystem(SceneSystem);

		this.chooseInstances(now);

		if (this.paletteVersion !== ModelPalette.version) {
			this.paletteVersion = ModelPalette.version;
			this.palette.needsUpdate = true;
		}

		for (const [name, object] of objects.instancedObjects) {
			this.updateInstanceMesh(name, object);
		}
	}

	/** Which instances there are, and who sees which of them. Turning the head only asks the second, unless it goes far */
	private chooseInstances(now: number): void {
		const sceneSystem = this.systemManager.getSystem(SceneSystem);
		const {camera, tiles} = sceneSystem.objects;
		const {chosen} = this;
		const {x, y, z} = camera.position;
		const direction = this.camera.getWorldDirection(new THREE.Vector3());
		const loaded = `${this.tiles.size},${tiles[tiles.length - 1]?.localId}`;
		const spareTurn = this.hasParts ? GatherTurn : 0;
		const isGathered = Math.hypot(x - chosen.x, y - chosen.y, z - chosen.z) < ChooseMeters &&
			direction.distanceTo(chosen.gathered) < Math.max(spareTurn, ChooseTurn) &&
			now - chosen.time < (chosen.tiles === loaded ? ChooseEvery : ChooseTileEvery);

		if (isGathered && direction.distanceTo(chosen.direction) < ChooseTurn && chosen.lens === this.lensKey) {
			return;
		}

		Object.assign(chosen, {direction, lens: this.lensKey});
		this.choice++;

		if (isGathered && this.hasParts) {
			return;
		}

		Object.assign(chosen, {x, y, z, gathered: direction, time: now, tiles: loaded});
		sceneSystem.flat?.update(camera.position, this.camera.fov, this.renderer.domElement.height);
		sceneSystem.updateInstancedObjectsBuffers(tiles, camera, this.pivot, (box: AABB3D) => {
			const {min, max} = box;
			// what may come into the picture before they are gathered again
			const margin = ViewMargin + spareTurn * Math.hypot((min.x + max.x) / 2 - x, (min.z + max.z) / 2 - z);

			return camera.frustumPlanes.every(plane =>
				plane.x * (plane.x > 0 ? max.x : min.x) +
				plane.y * (plane.y > 0 ? max.y : min.y) +
				plane.z * (plane.z > 0 ? max.z : min.z) + plane.w > -margin
			);
		});
	}

	private updateInstanceMesh(name: string, object: InstancedObject): void {
		let entry = this.instances.get(object);

		if (object.instanceCount === 0) {
			if (entry) {
				entry.mesh.visible = false;

				if (entry.previous) {
					entry.previous.visible = false;
				}

				if (entry.stand) {
					entry.stand.visible = false;
				}

				// Hidden without asking who sees it: that has to be asked again
				entry.instances = null;
			}

			return;
		}

		if (!entry || entry.model !== object.model) {
			// The last one that was drawn: of a model that never got ready nobody has seen anything
			const previous = entry && (entry.mesh.parent ? entry.mesh : entry.previous);

			const structure = Tile3DInstanceLODConfig[name as Tile3DInstanceType]?.structure ??
				(object instanceof StretchedInstancedObject ? InstanceStructure.Stretched : InstanceStructure.Generic);
			const mesh = new THREE.Mesh(
				createInstanceGeometry(object.model, structure, object.instanceCount),
				this.getInstanceLook(name, object, structure)
			);

			mesh.name = name;
			allowAlike(mesh);
			mesh.frustumCulled = false;
			mesh.receiveShadow = true;
			const throwsShadow = !WithoutShadow.includes(name) && !Tile3DInstanceLODConfig[name as Tile3DInstanceType]?.noShadow &&
				!(object instanceof GenericInstancedObject && !object.castsShadow);

			mesh.userData.picture = this.getInstancePicture(object);

			const isNew = !this.ready.has(this.getReadyKey(mesh));

			const made: InstanceMesh = {
				mesh, model: object.model, instances: null, structure, sorted: null, choice: 0, previous,
				stand: entry?.stand, standModel: entry?.standModel, standSorted: null
			};
			mesh.castShadow = throwsShadow && !this.getStandModel(name, object);
			this.choosePart(mesh, () => made.sorted);
			entry = made;
			this.instances.set(object, entry);

			// Of a person there is one mesh for each moment of a step: those that share a picture are drawn at once
			if (isNew) {
				this.showWhenReady(object, entry);
			} else {
				this.show(object, entry);
			}
		}

		// The camera has moved: others are in the picture
		if (entry.instances !== object.instances || this.hasParts && entry.choice !== this.choice) {
			const sorted = measure('排實例', () => this.sortInstances(name, object, entry.structure));

			entry.sorted = sorted;
			this.fillInstances(entry.mesh, object.model, entry.structure, sorted.instances);
			entry.instances = object.instances;
			entry.choice = this.choice;
		}

		const views = this.getInstanceViews(entry.sorted, entry.mesh.castShadow);

		setViews(entry.mesh, object instanceof GenericInstancedObject && object.isShadowOnly ? views & ~1 : views);
		entry.mesh.position.set(object.position.x - this.pivot.x, object.position.y, object.position.z - this.pivot.y);

		const standModel = this.getStandModel(name, object);

		// its shadow comes with it: before that its pictures would be sent in the middle of a frame
		if (standModel && this.ready.has(this.getReadyKey(entry.mesh))) {
			this.updateStand(name, entry, standModel);
		}
	}

	private fillInstances(mesh: any, model: ModelSourceBuffers, structure: InstanceStructure, instances: Float32Array): void {
		if (!setInstances(mesh.geometry, instances)) {
			mesh.geometry.dispose();
			mesh.geometry = createInstanceGeometry(model, structure, instances.length / InstanceStructureSchemas[structure].componentsPerInstance);
			setInstances(mesh.geometry, instances);
		}
	}

	private getInstanceViews({counts}: SortedInstances, throwsShadow: boolean): Views {
		return counts.reduce((views, count, view) => views | (count > 0 && (view === 0 || throwsShadow) ? 1 << view : 0), 0);
	}

	/** A townhouse up close has 15000 triangles; its shadow is that of the townhouse across the street. Null for what throws its own */
	private getStandModel(name: string, object: InstancedObject): ModelSourceBuffers | null {
		if (Tile3DInstanceLODConfig[name as Tile3DInstanceType]?.noShadow) {
			return this.systemManager.getSystem(SceneSystem).objects.instancedObjects.get(`${name}Mid`).model;
		}

		return object instanceof GenericInstancedObject ? object.shadowModel : null;
	}

	private updateStand(name: string, entry: InstanceMesh, model: ModelSourceBuffers): void {
		const {instances} = entry.sorted;

		if (!entry.stand || entry.standModel !== model) {
			if (entry.stand) {
				this.scene.remove(entry.stand);
				letGo(entry.stand);
			}

			// a stand without the surface of its model is drawn with the plain material
			const material = entry.mesh.material.userData.plain && !model.surface ? entry.mesh.material.userData.plain : entry.mesh.material;

			entry.stand = new THREE.Mesh(createInstanceGeometry(model, entry.structure, 1), material);
			entry.standModel = model;
			entry.stand.name = `${name} stand`;
			entry.stand.castShadow = true;
			allowAlike(entry.stand);
			entry.stand.userData.picture = entry.mesh.userData.picture;
			entry.stand.frustumCulled = false;
			entry.standSorted = null;
			this.scene.add(entry.stand);
		}

		if (entry.standSorted !== entry.sorted) {
			const {stand, sorted} = entry;

			this.fillInstances(stand, model, entry.structure, instances);
			this.choosePart(stand, () => sorted);
			entry.standSorted = sorted;
		}

		// the shadow maps alone
		setViews(entry.stand, this.getInstanceViews(entry.sorted, true) & ~1);
		entry.stand.position.copy(entry.mesh.position);
	}

	private async showWhenReady(object: InstancedObject, entry: InstanceMesh): Promise<void> {
		await this.warmup.prepare(entry.mesh);

		if (this.instances.get(object) !== entry) {
			letGo(entry.mesh);
			return;
		}

		this.ready.add(this.getReadyKey(entry.mesh));
		this.show(object, entry);
	}

	private show(object: InstancedObject, entry: InstanceMesh): void {
		if (entry.previous) {
			this.scene.remove(entry.previous);
			letGo(entry.previous);
			entry.previous = null;
		}

		this.scene.add(entry.mesh);

		if (object instanceof GenericInstancedObject) {
			object.onShown?.();
		}
	}

	/** Each camera draws its own instances */
	private choosePart(mesh: any, getSorted: () => SortedInstances): void {
		mesh.onBeforeRender = (_renderer: any, _scene: any, camera: any): void => {
			const {geometry} = mesh;
			const sorted = getSorted();

			if (!sorted) {
				return;
			}

			const view = Math.log2(this.getViewBit(camera));

			geometry.instanceCount = sorted.counts[view] ?? 0;
			(geometry.userData.parts ??= {}).firstInstance = sorted.starts[view] ?? 0;
		};
	}

	private sortInstances(name: string, object: InstancedObject, structure: InstanceStructure): SortedInstances {
		const {min, max} = object.model.boundingBox;
		const {x, y, z} = this.systemManager.getSystem(SceneSystem).objects.camera.position;
		const {position} = object;
		const eye = {x: x - position.x, y: y - position.y, z: z - position.z};
		const stride = InstanceStructureSchemas[structure].componentsPerInstance;
		const radius = Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) / 2;
		const isStretched = structure === InstanceStructure.Advanced;
		// wires have three scales and no shadow
		const own = object instanceof GenericInstancedObject ? object.smallestSeen : 0;
		const plant = object instanceof GenericInstancedObject && object.standsFor || name;
		const smallest = isStretched ? 0 : own ? own + this.quality.level.smallestThing : this.quality.level.smallestThing;

		if (!this.hasParts) {
			const {instances, counts} = thinOut(object.instances, stride, radius, eye, smallest, this.getShadowReaches());

			return {instances, starts: [0, ...counts.map(() => 0)], counts: [instances.length / stride, ...counts]};
		}

		const reach = Math.hypot(...[[min.x, max.x], [min.y, max.y], [min.z, max.z]].map(ends => Math.max(...ends.map(Math.abs))));
		const shape: InstanceShape = {stride, radius, reach, isStretched};
		// from the instances to the origin of the scene
		const [left, top] = [position.x - this.pivot.x, position.z - this.pivot.y];

		return sortViews(object.instances, shape, {
			eye,
			smallest,
			// the four sides; `viewVolume` is that of this frame
			planes: this.viewVolume.planes.slice(0, 4).map(({normal, constant}: any) => [
				normal.x, normal.y, normal.z, constant + normal.x * left + normal.y * position.y + normal.z * top
			]),
			step: ChooseMeters,
			turn: ChooseTurn,
			sparseFrom: this.coarse > 1 && plant in SparseFrom && !this.systemManager.getSystem(SceneSystem).flat?.isShown(plant) ? SparseFrom[plant] : 0,
			texels: this.shadowViews.maps.map(({texel}) => texel),
			getMaps: (px, py, pz, r) => this.shadowViews.getMaps(px + left, py + position.y, pz + top, r, ChooseTurn)
		});
	}

	private getReadyKey({userData, material}: any): any {
		return userData.picture ?? material;
	}

	private getInstancePicture(object: InstancedObject): any {
		const {picture = null, foliage = 0} = object instanceof GenericInstancedObject ? object : {};

		// leaves are sRGB for the graphics card, as in the woods, which have the same pictures
		// and bark goes on up the trunk
		return picture && getBitmapTexture(picture, foliage > 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace, foliage === 1);
	}

	/** One material more for houses and one for the rest, whatever the number of models with a surface */
	private getInstanceLook(name: string, object: InstancedObject, structure: InstanceStructure): any {
		const isHouse = /^house\d+(Mid|Far)?$/.test(name);
		const plain = isHouse ? this.materials.townhouse : this.getInstanceMaterial(object, structure, OnWheels.test(name));

		if (!object.model.surface || structure !== InstanceStructure.Generic) {
			return plain;
		}

		const key = isHouse ? 'surface house' : 'surface model';

		if (!this.instanceMaterials.has(key)) {
			const material = addSurface(this.materials.createInstance(false, false, isHouse));

			material.userData.plain = plain;
			this.instanceMaterials.set(key, material);
		}

		return this.instanceMaterials.get(key);
	}

	private getInstanceMaterial(object: InstancedObject, structure: InstanceStructure, isOnWheels: boolean): any {
		if (structure === InstanceStructure.Tree) {
			return this.materials.tree;
		}

		if (structure === InstanceStructure.Advanced) {
			return this.materials.wire;
		}

		// What hangs on the plain blocks is made of the parts of the townhouses (#1330)
		if (structure === InstanceStructure.Stretched) {
			return this.materials.townhouse;
		}

		const {picture = null, foliage = 0} = object instanceof GenericInstancedObject ? object : {};
		const key = foliage > 0 ? `foliage ${foliage}` : `${picture ? 'picture' : 'palette'} ${isOnWheels}`;

		if (!this.instanceMaterials.has(key)) {
			this.instanceMaterials.set(key, foliage > 0 ?
				this.materials.createFoliage(foliage === 2) : this.materials.createInstance(picture !== null, isOnWheels));
		}

		return this.instanceMaterials.get(key);
	}
}
