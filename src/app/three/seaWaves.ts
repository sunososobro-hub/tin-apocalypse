import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import '../../../partmoor/sea/seawaves.js';
import Config from "~/app/Config";
import evaluateParts from "~/app/partmoorEvaluate";
import {fetchPart} from "~/app/partmoorRelease";
import SceneSystem from "~/app/systems/SceneSystem";
import TerrainSystem from "~/app/systems/TerrainSystem";
import type Tile from "~/app/objects/Tile";
import {isPhone} from "~/app/three/engineChoice";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import {getLandDistance, getWaveDepth, getWayOut, readWaveDepth, SeaDepth, WaveReach} from "~/app/three/seaDepth";
import {canSurf} from "~/app/three/surfPlace";
import type {ShoreSurf, ShoreTiles} from "~/app/three/surf";
import {FieldSide, readSeaField, SeaField, SeaTile, workSeaField} from "~/lib/scenery/seaField";
import {createSeaReport} from "~/app/world/weather/seaReport";
import {isUnderSea, setSeaWaves} from "~/lib/scenery/seaLift";
import {chooseSea, SeaConfig} from "~/lib/scenery/seaState";
import {isIslandShown} from "~/lib/scenery/island";
import getMapmoor from "~/lib/mapmoor";

// The sea that rises and falls (#1293). The waves are partmoor's `seawaves`, and how the water looks is that of all other water
// (waterSurface.ts). Here is where they are: on a round sheet that goes with the camera, over the sea of the map, lower and
// lower towards the land and far out, where the flat sea of the tiles goes on (seaDepth.ts). Rivers and ponds have none.
// Which sea it is: seaState.ts, and seaReport.ts for the real one

/** x is the north here */
const North = [1, 0];
/** Cells of the sheet: meters of the smallest, and how many in a turn */
const Sheet = {computer: {near: 0.5, around: 160}, phone: {near: 0.6, around: 96}};
/** Seconds between two looks at which sea is near, and until the waves have risen */
const Look = 0.5;
const Rise = 2;
/** Meters the camera may go before the way to the land is worked out again */
const Drift = 120;
/** Meters above the sea from which there are less waves, and none */
const High = [700, 1200];
/** Meters. Open sea of which there is no tile: as in farSea.ts */
const Highest = 0.5;
/** Map units from a place to where the sea is looked for, to have the surf ready */
const Nearby = [0, 30, 60, 85].flatMap(away => Array.from({length: away ? 8 : 1}, (_, i) => [Math.cos(i * Math.PI / 4) * away, Math.sin(i * Math.PI / 4) * away]));
/** After the water of all tiles and what lies on the ground */
const Order = 100;

const toSeaTile = ({position, water, sea}: Tile): SeaTile => ({
	position, sea: water && sea, isWet: (x, z): boolean => getMapmoor().readWaterMap(water, x, z)
});

/** Nothing was on that piece of the map: beyond its end there is only sea */
const isBlank = ({water, roads, extrudedMesh, projectedMesh}: Tile): boolean =>
	!water && !roads?.length && extrudedMesh.data.positionBuffer.length === 0 && !(projectedMesh.boundingBox.max.x > projectedMesh.boundingBox.min.x);

export default function createSeaWaves(context: ThreeContext): ThreePart {
	const wish = chooseSea(location.search, SeaConfig, navigator.webdriver);

	if (!wish) {
		return {};
	}

	const {view, systemManager} = context;
	const {picture, corner, size, share} = SeaDepth;
	const report = wish.isLive ? createSeaReport(wish.state) : null;
	let field: SeaField = null;
	let sea: PartmoorSea = null;
	let mesh: any = null;
	let isReady = false;
	let risen = 0;
	/** Seconds the sea has still to go on */
	let passed = 0;
	let sinceLook = Look;
	/** What the field was last asked for */
	let asked = {x: Infinity, z: Infinity, tiles: ''};
	const tiles: ShoreTiles = new Map();
	let surf: ShoreSurf = null;
	let isLoading = false;

	const isOpenSea = (x: number, z: number): boolean => {
		const heights = systemManager.getSystem(TerrainSystem).terrainHeightProvider;
		const steps = [-0.5, -0.25, 0, 0.25, 0.5].map(part => part * Config.TileSize);

		return isIslandShown() && steps.every(dx => steps.every(dz => {
			const height = heights.getLandHeight(x + dx, z + dz, true);

			return height !== null && height <= Highest;
		}));
	};

	const look = (): void => {
		const {objects} = systemManager.getSystem(SceneSystem);
		// of the map: `context.camera` has its place from the pivot
		const {x, z} = objects.camera.position;

		if (field?.hasSea) {
			report?.look(x, z);
		}

		const reach = FieldSide / 2 * Config.TileSize / 64 + Config.TileSize;
		const near = objects.tiles.filter(({position, extrudedMesh}) =>
			extrudedMesh && Math.abs(position.x - x) < reach && Math.abs(position.z - z) < reach);
		const tiles = near.map(({localId}) => localId).sort().join();

		if (tiles === asked.tiles && Math.hypot(x - asked.x, z - asked.z) < Drift) {
			return;
		}

		asked = {x, z, tiles};
		context.work.add(function* (): Generator<void> {
			const next = yield* workSeaField({x, z}, near.filter(tile => !tile.disposed && !isBlank(tile)).map(toSeaTile), Config.TileSize, isOpenSea);

			// the picture and its place belong together
			if (next.hasSea || field?.hasSea) {
				picture.image.data.set(next.data);
				picture.needsUpdate = true;
			}

			field = next;
		}, {order: 0, key: 'sea field'});
	};

	/** A shore that the surf reaches, from a place of the map */
	const isBySea = (x: number, z: number): boolean => field?.hasSea && Nearby.some(([dx, dz]) => readSeaField(field, x + dx, z + dz) > 0);

	/** Loaded with the first shore */
	const load = async (): Promise<void> => {
		isLoading = true;

		try {
			const {partmoorSource} = globalThis as {partmoorSource?: string};
			const [{default: createShoreSurf}, {parts, ...part}] = await Promise.all([
				import('./surf'), fetchPart('surf', partmoorSource, fetch.bind(globalThis), evaluateParts)
			]);

			Object.assign(Partmoor, part);
			surf = createShoreSurf(context, tiles, isBySea);
		} catch (e) {
			// the sea stays as it is, and is not asked again
			console.warn('No waves come ashore', e);
		}
	};

	const create = (): void => {
		const phone = isPhone();
		const {position, spacing, index} = Partmoor.seaSheet({...phone ? Sheet.phone : Sheet.computer, far: WaveReach});
		const geometry = new THREE.BufferGeometry();

		sea = Partmoor.createSeaWaves(THREE, TSL, {
			...wish.state, renderer: context.renderer, tier: phone || wish.isLight ? 'light' : 'auto', north: North
		});
		geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
		geometry.setAttribute('spacing', new THREE.BufferAttribute(spacing, 1));
		geometry.setIndex(new THREE.BufferAttribute(index, 1));

		const at = TSL.positionGeometry.xz.add(view.camera);
		const waves = sea.waves({
			at, waterDepth: getWaveDepth(at, view.camera), shore: getWayOut(at, view.camera, Partmoor.SEA_WAVES.shoreWidth),
			spacing: TSL.attribute('spacing', 'float')
		});

		mesh = new THREE.Mesh(geometry, context.materials.createSea(at, waves, (place: any) => getWaveDepth(place, view.camera), getLandDistance));
		mesh.name = 'sea waves';
		// it is all around the camera
		mesh.frustumCulled = false;
		mesh.receiveShadow = true;
		mesh.renderOrder = Order;
		context.warmup.prepare(mesh).then(() => {
			mesh.visible = false;
			context.scene.add(mesh);
			isReady = true;
		});
	};

	setSeaWaves((x, z) => {
		const depth = isReady && field?.hasSea ? readWaveDepth(readSeaField(field, x, z), risen) : 0;

		return depth > 0 ? sea.surfaceAt(x - context.pivot.x, z - context.pivot.y, {waterDepth: depth}).height : 0;
	});

	return {
		addTile(tile, _, pieces): void {
			if (canSurf()) {
				tiles.set(tile, {tile, pieces});
			}
		},

		removeTile(tile): void {
			tiles.delete(tile);
		},

		update(deltaTime: number): void {
			const {camera, pivot} = context;

			sinceLook += deltaTime;

			if (sinceLook >= Look) {
				sinceLook = 0;
				look();
			}

			if (field?.hasSea && !sea) {
				create();
			}

			if (!isReady) {
				return;
			}

			if (report) {
				sea.set(report.update(deltaTime, risen > 0));
			}

			const high = THREE.MathUtils.smoothstep(camera.position.y, High[0], High[1]);
			const isSeen = field.hasSea && high < 1 && context.mapShare < 1;

			risen = isSeen ? Math.min(1, risen + deltaTime / Rise) : 0;
			// From below the sea is as it was, and so is the ground under it
			share.value = isUnderSea(camera.position.y) ? 0 : risen * (1 - high);
			mesh.visible = share.value > 0;
			size.value = FieldSide * field.cell;
			corner.value.set(field.x - pivot.x, field.z - pivot.y);

			if (isSeen) {
				sea.setOrigin(pivot.x, pivot.y);
				// the sea as it was when the swimmer was lifted by it: it goes on once it is drawn
				sea.seconds -= deltaTime;
				sea.update(deltaTime, camera.position.x, camera.position.z);
				passed = deltaTime;
			}

			if (canSurf() && !isLoading && isSeen && isBySea(camera.position.x + pivot.x, camera.position.z + pivot.y)) {
				load();
			}

			// it draws all of the sea while it is there
			if (surf?.update(deltaTime, sea, isSeen && risen === 1)) {
				mesh.visible = false;
			}
		},

		draw(): void {
			if (passed > 0) {
				sea.seconds += passed;
				passed = 0;
			}
		}
	};
}

