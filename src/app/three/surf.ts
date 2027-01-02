import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import Config from "~/app/Config";
import ControlsSystem from "~/app/systems/ControlsSystem";
import SceneSystem from "~/app/systems/SceneSystem";
import type Tile from "~/app/objects/Tile";
import {isPhone} from "~/app/three/engineChoice";
import {GroundIndex, GroundPiece} from "~/app/three/grassLand";
import {groundNoise} from "~/app/three/groundNodes";
import type {ThreeContext} from "~/app/three/parts";
import {getGroundKind, GroundKind} from "~/app/three/projectedRuns";
import {getLandDistance, getWaveDepth, getWayOut, WaveReach} from "~/app/three/seaDepth";
import {fillSurfPicture, getSurfWater, SurfPlace} from "~/app/three/surfPlace";
import type {SnowedGround} from "~/app/three/snow";
import {getIslandFloor} from "~/app/terrain/islandLand";
import getMapmoor from "~/lib/mapmoor";
import MathUtils from "~/lib/math/MathUtils";
import {readSeaCells} from "~/lib/scenery/sea";
import {isUnderSea} from "~/lib/scenery/seaLift";
import {asksForSurf, SeaConfig} from "~/lib/scenery/seaState";
import {readShoreLand, ShoreCell, ShoreLand, ShoreSquares, workShoreLand} from "~/lib/scenery/shoreLand";
import {ProjectedTextures as T} from "~/lib/tile-processing/tile3d/textures";

// The waves that come ashore (#1400): partmoor's `surf` breaks them, runs them up the beach and wets the sand. Here is where that is: on
// the shore around the camera, as the map has it (shoreLand.ts). There one sheet of water goes from the sand out to sea, in the place of
// that of seaWaves.ts; the sand goes down below it (surfPlace.ts). Loaded once a shore is near, and no work at all away from one

const {attribute, cameraPosition, float, mix, positionGeometry, positionWorld, smoothstep, uniform, vec3} = TSL;

/** Seconds between two looks at the shore, and until all of it is there or gone */
const Look = 0.4;
const Rise = 1.5;
/** Map units from the camera to the middle of the surf, the way one looks */
const Ahead = 10;
/** Map units the middle may be from that of the land as it was worked out: before it is done anew, and before there is no surf */
const Drift = 24;
const Farthest = ShoreSquares * ShoreCell / 2 - 52;
/** Map units above the sea from which one sees less of it, and none is worked out */
const High = [45, 70];
/** Rings of squares from the surf to the horizon */
const Rim = {full: 64, phone: 40};
const Order = 100;
/** Map units above the sea up to which open land is sand, and up to which it is nothing else */
const SandTop = 0.95;
const SandFull = 0.5;
/** The same for grass: none grows lower */
const GrassFrom = 0.8;

/** Ground that water runs over. Roads, paving and concrete stop it */
const Soft: ReadonlySet<number> = new Set([
	T.Rock, T.Sand, T.Soil, T.Grass, T.Garden, T.ManicuredGrass, T.ForestFloor, T.Gravel, T.DirtRoad, T.SandRoad, T.Farmland0, T.Farmland1, T.Farmland2
]);

/** From this step of the picture's quality on there is no surf (0 is the best, PictureQuality.ts). A phone begins at 2 */
const SparedFrom = {auto: 2, phone: 3};
/** It comes back when the picture gets better, but only so often: where the surf itself is too much it would come and go */
const MostDrops = 2;

interface ShoreTile {
	tile: Tile;
	pieces: GroundPiece[];
	index?: GroundIndex;
}

export type ShoreTiles = Map<Tile, ShoreTile>;

export interface ShoreSurf {
	/** True while it draws the sea */
	update(seconds: number, sea: PartmoorSea, isSeen: boolean): boolean;
}

/** What the ground near it wants to know, see groundMarks.ts */
export interface WetShore {
	isOn(): boolean;
	/** TSL, inside `Fn` */
	soak(on: SnowedGround, place: any, water: any, up: any, sand: () => SnowedGround, share?: any): any;
}

const isNear = ({position}: Tile, x: number, z: number, reach: number): boolean =>
	position.x < x + reach && position.x + Config.TileSize > x - reach && position.z < z + reach && position.z + Config.TileSize > z - reach;

export default function createShoreSurf(context: ThreeContext, tiles: ShoreTiles, isBySea: (x: number, z: number) => boolean): ShoreSurf {
	const {bed, rise, calm, runUp, look, sound} = SeaConfig.surf;
	const {camera, pivot, view, heights, systemManager} = context;
	const tier = isPhone() || asksForSurf(location.search) ? 'phone' : 'auto';
	const center = uniform(new THREE.Vector2());
	const facing = new THREE.Vector3();
	let surf: PartmoorSurf = null;
	let mesh: any = null;
	let isReady = false;
	let land: ShoreLand = null;
	let asked = {x: Infinity, z: Infinity, tiles: ''};
	let isWorking = false;
	let amount = 0;
	let sinceLook = Look;
	let sinceSound = 0;
	let isSpared = false;
	let drops = 0;

	context.quality.onChange((_, index) => {
		const isLeast = index >= SparedFrom[tier];

		drops += +(isLeast && !isSpared);
		isSpared = isLeast;
	});

	const getTileAt = (x: number, z: number): ShoreTile | undefined => {
		for (const entry of tiles.values()) {
			if (isNear(entry.tile, x, z, 0)) {
				return entry;
			}
		}

		return undefined;
	};

	/** Of the tiles there are now. Places come row after row: the last tile is the likeliest */
	const createAround = (scale: number): Parameters<typeof workShoreLand>[1] => {
		const {readWaterMap, readWallWater} = getMapmoor();
		const {collision} = systemManager.getSystem(ControlsSystem);
		const offset = view.patternOffset.value;
		let last: ShoreTile = undefined;
		const find = (x: number, z: number): ShoreTile | undefined => last && isNear(last.tile, x, z, 0) ? last : last = getTileAt(x, z);

		return {
			scale,
			isSea(x, z): boolean | null {
				const tile = find(x, z)?.tile;

				if (!tile) {
					return null;
				}

				const [localX, localZ] = [x - tile.position.x, z - tile.position.z];

				if (!tile.water || !readWaterMap(tile.water, localX, localZ)) {
					return false;
				}

				return tile.sea && readSeaCells(tile.sea, localX, localZ, Config.TileSize) ? true : null;
			},
			isBelowWall(x, z): boolean {
				const {tile} = find(x, z);

				return readWallWater(tile.water, x - tile.position.x, z - tile.position.z);
			},
			getLand: (x, z): number => heights.getHeightAt(x, z),
			isHard(x, z): boolean {
				const entry = find(x, z);

				// not there yet
				if (!entry) {
					return true;
				}

				const {position} = entry.tile;
				const texture = entry.index?.getTexture(x - position.x, z - position.z, x - pivot.x + offset.x, z - pivot.y + offset.y) ?? -1;

				return texture >= 0 && (getGroundKind(texture) === GroundKind.Road || getGroundKind(texture) === GroundKind.Surface && !Soft.has(texture)) ||
					collision.getFloorHeight(x, z, heights.getHeightAt(x, z)) !== null || collision.getRoofHeight(x, z) !== null;
			},
			walls: [...tiles.values()].flatMap(({tile: {position, huggingMesh}}) => {
				const walls: number[][] = [];

				for (let i = 0; i < (huggingMesh?.walls.length ?? 0); i += 5) {
					const [ax, az, bx, bz] = huggingMesh.walls.subarray(i, i + 4);

					walls.push([ax + position.x, az + position.z, bx + position.x, bz + position.z]);
				}

				return walls;
			}),
			getFloor: getIslandFloor
		};
	};

	const lookAround = (x: number, z: number): void => {
		const reach = ShoreSquares * ShoreCell / 2 + Drift;
		const near = [...tiles.values()].filter(({tile}) => isNear(tile, x, z, reach));
		const names = near.map(({tile}) => tile.localId).sort().join();

		if (isWorking || !isBySea(x, z) || !heights.isKnown(x, z) || names === asked.tiles && Math.hypot(x - asked.x, z - asked.z) < Drift) {
			return;
		}

		const isOther = names !== asked.tiles;

		asked = {x, z, tiles: names};
		isWorking = true;
		context.work.add(function* (): Generator<void> {
			try {
				for (const entry of near) {
					entry.index ??= yield* GroundIndex.build(entry.pieces);
				}

				const next = yield* workShoreLand(
					{x, z}, createAround(MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(x, z).lat)), {bed, rise, calm, runUp}
				);

				// the picture and its place belong together
				fillSurfPicture(next);
				land = next;

				if (isOther) {
					surf?.groundChanged();
				}
			} finally {
				isWorking = false;
			}
		}, {order: 0, key: 'shore'});
	};

	const create = (sea: PartmoorSea): void => {
		surf = Partmoor.createSurf(THREE, TSL, {
			renderer: context.renderer, sea, tier, ground: (x, z) => readShoreLand(land, x + pivot.x, z + pivot.y), ...look
		});

		if (surf.tier === 'light') {
			return;
		}

		const {position, spacing, index} = Partmoor.surfSheet({tier: surf.tier, far: WaveReach, rim: Rim[surf.tier]});
		const geometry = new THREE.BufferGeometry();

		geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
		geometry.setAttribute('spacing', new THREE.BufferAttribute(spacing, 1));
		geometry.setIndex(new THREE.BufferAttribute(index, 1));

		const at = positionGeometry.xz.add(center);
		const place = getSurfWater(at);
		const waves = surf.waves({
			at, waterDepth: mix(getWaveDepth(at, view.camera), place.x, smoothstep(0, 0.3, place.y)),
			shore: getWayOut(at, view.camera, Partmoor.SEA_WAVES.shoreWidth), spacing: attribute('spacing', 'float')
		});
		const lower = vec3(0, place.z, 0);
		const seen = TSL.varying(place);
		const vAt = TSL.varying(at);
		/** Beyond what the surf works out the water ends where it meets the sand */
		const edge = mix(smoothstep(0, 0.04, seen.x.add(seen.z).add(positionWorld.y)), waves.edge, smoothstep(0.3, 0.6, seen.y));
		const share = smoothstep(0.3, 0.9, seen.y);

		mesh = new THREE.Mesh(geometry, context.materials.createSurf(at, {
			offset: waves.offset.sub(lower), edge, share, waves: {...waves, through: waves.through.mul(share)},
			isSeen: seen.y.greaterThan(0).select(edge, getWaveDepth(vAt, view.camera)).greaterThan(0.004),
			shore: mix(getLandDistance(vAt), waves.depth.max(0).mul(6).add(0.5), share)
		}));
		mesh.name = 'surf';
		mesh.frustumCulled = false;
		mesh.receiveShadow = true;
		mesh.renderOrder = Order;
		context.warmup.prepare(mesh).then(() => {
			mesh.visible = surf.object.visible = false;
			context.scene.add(mesh, surf.object);
			isReady = true;
			context.shore = {isOn: (): boolean => amount > 0, soak};
			heights.addClearing((x, z) => readShoreLand(land, x, z) < GrassFrom);
		});
	};

	/** Sand gets darker and smooth, and where the last of the water has just sunk in it shines. What is left of the foam goes by noise that never repeats */
	const soak: WetShore['soak'] = (on, place, {x: depth, y: near}, up, sand, share = 1) => {
		const washed = float(0).toVar();

		TSL.If(SurfPlace.amount.greaterThan(0), () => {
			const {wet, film, bubbles} = surf.ground(place);
			const at = place.add(view.patternOffset).toVar();
			const ragged = groundNoise(at.div(1.7).add(7)).mul(0.6).add(groundNoise(at.div(0.4).add(19)).mul(0.4)).sub(0.5);
			
			washed.assign(smoothstep(-SandTop, -SandFull, depth.add(ragged.mul(0.5))).mul(smoothstep(0, 0.4, near)).mul(share));

			// neither soil nor grass stays where waves run
			TSL.If(washed.greaterThan(0), () => {
				const beach = sand();

				on.color.assign(mix(on.color, beach.color, washed));
				on.roughness.assign(mix(on.roughness, beach.roughness, washed));
				on.normal.assign(mix(on.normal, beach.normal, washed).normalize());
			});

			const soaked = wet.mul(SurfPlace.amount).toVar();

			TSL.If(soaked.add(bubbles).greaterThan(0.01), () => {
				const shine = film.mul(SurfPlace.amount).toVar();
				// from farther away only its average
				const lace = mix(
					groundNoise(at.div(0.19)).mul(0.5).add(groundNoise(at.div(0.07).add(31)).mul(0.5)), 0.5,
					smoothstep(6, 18, place.distance(cameraPosition.xz))
				);
				const white = smoothstep(0.55, 1.05, lace.mul(0.9).add(bubbles.mul(0.5))).mul(smoothstep(0.1, 0.6, bubbles)).mul(0.5).toVar();

				on.color.assign(mix(on.color.mul(mix(vec3(1), vec3(0.6, 0.58, 0.58), soaked)), vec3(0.9, 0.92, 0.92), white));
				on.normal.assign(mix(on.normal, up, shine.max(soaked.mul(0.5))).normalize());
				on.roughness.assign(mix(mix(on.roughness, float(0.55), soaked), float(0.14), shine).add(white.mul(0.5)).min(1));
			});
		});

		return washed;
	};

	const light = (): void => {
		const {sun, skyLight} = context;
		const toList = (color: any, power: number): number[] => [color.r, color.g, color.b].map(v => v * power / Math.PI);

		surf.set({
			sun: view.sun.value.toArray(), sunColor: toList(sun.color, sun.intensity), skyColor: toList(skyLight.color, skyLight.intensity)
		});
	};

	/** A wave is heard where it comes ashore: the nearest loud one, and not all of them, or it is a noise */
	const hear = (seconds: number): void => {
		const controls = systemManager.getSystem(ControlsSystem);
		const hits = surf.takeHits().map(({x, z, loud}) => ({
			x: x + pivot.x, z: z + pivot.y, loud, near: loud / (1 + Math.hypot(x - camera.position.x, z - camera.position.z) / sound.near)
		})).sort((a, b) => b.near - a.near);

		sinceSound += seconds;

		if (hits.length > 0 && hits[0].loud > sound.least && sinceSound > sound.gap) {
			sinceSound = 0;
			controls.hearWave(hits[0].x, hits[0].z, hits[0].loud);
		}
	};

	return {
		update(seconds, sea, isSeen): boolean {
			camera.getWorldDirection(facing);

			const flat = Math.hypot(facing.x, facing.z) || 1;
			const [x, z] = [camera.position.x + facing.x / flat * Ahead, camera.position.z + facing.z / flat * Ahead];
			const isLow = isSeen && !isSpared && drops < MostDrops && camera.position.y < High[1] && !isUnderSea(camera.position.y);

			sinceLook += seconds;

			if (isLow && sinceLook > Look) {
				sinceLook = 0;
				lookAround(x + pivot.x, z + pivot.y);

				if (surf && isReady) {
					light();
				}
			}

			if (land?.hasBeach && !surf) {
				create(sea);
			}

			if (!isReady) {
				return false;
			}

			const away = Math.max(...[x + pivot.x - (land.x + ShoreSquares / 2) * ShoreCell, z + pivot.y - (land.z + ShoreSquares / 2) * ShoreCell].map(Math.abs));
			const isThere = isLow && land.hasBeach && away < Farthest;
			const wanted = isThere && !systemManager.getSystem(ControlsSystem).isAfloat ? 1 - THREE.MathUtils.smoothstep(camera.position.y, High[0], High[1]) : 0;

			amount = isThere ? Math.max(0, Math.min(1, amount + Math.sign(wanted - amount) * Math.min(Math.abs(wanted - amount), seconds / Rise))) : 0;
			SurfPlace.amount.value = amount;
			mesh.visible = surf.object.visible = amount > 0;

			if (amount === 0) {
				return false;
			}

			SurfPlace.corner.value.set(land.x * ShoreCell - pivot.x, land.z * ShoreCell - pivot.y);
			SurfPlace.middle.value.set(x, z);
			// its alpha is how much one sees of it, and not how much of its light comes from all around: none, or it was lit by the sand as well
			mesh.material.blendSrcAlpha = context.hasFinish ? THREE.ZeroFactor : THREE.OneFactor;
			surf.setOrigin(pivot.x, pivot.y);
			surf.update(seconds, x, z);
			center.value.set(...Partmoor.surfSheetAt(x, z, {tier: surf.tier, origin: [pivot.x, pivot.y]}));
			hear(seconds);

			return true;
		}
	};
}
