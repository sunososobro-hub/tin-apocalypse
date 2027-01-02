import * as THREE from 'three/webgpu';
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js';
import Config from "~/app/Config";
import ControlsSystem from "~/app/systems/ControlsSystem";
import SceneSystem from "~/app/systems/SceneSystem";
import TerrainSystem from "~/app/systems/TerrainSystem";
import {fetchPacked} from "~/app/three/train/fetchPacked";
import {createLook, layPictures} from "~/app/three/train/looks";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import {layCast} from "~/lib/scenery/trainConcrete";
import {createLand, Dressed, GetGround, getPlace, LandmarkMaterials, type Land, LandmarkShapes, LineLandmark, LineLandmarks, readShapes} from "~/lib/scenery/landmarks";

// Draws the landmarks beside the line of the scenery train (#1356): shapes of src/resources/landmarks/ on this game's land and in its
// light, pictures from meshmoor. One mesh for each picture and one for all plain colors. The road on a bridge is three/bridges.ts's

/** A landmark is let go that much farther off than it is fetched */
const Drop = 1.2;
/** Seconds between two looks at how the land lies, and before a file that did not come is asked for again */
const Every = 1;
const RetryAfter = 30;
/** Meters, farther than any of them is seen */
const Later = 1e6;
/** Meters over the land of the reference below which a corner is the foot of something: it goes down into the land of ours */
const Foot = -0.25;
const Deep = 1;
/** Meters over the floor: what is between these one walks into */
const WalkedInto = [0.4, 2];
/** Corners worked on between two looks at the time */
const Many = 6000;

/** Sets the normals: each face its own, or round where the landmark is */
function bend({smooth}: LineLandmark, geometry: any): void {
	geometry.computeVertexNormals();

	if (smooth) {
		toCreasedNormals(geometry, smooth * Math.PI / 180);
	}
}

interface Standing {
	group: any;
	shapes: LandmarkShapes;
	meshes: {mesh: any; far: number; only: number; count: number}[];
	/** What of the map's heights was there when it was last set on them, null before: they come finer as one comes nearer */
	land: string | null;
	key: number | null;
	walls: any[];
}

export default function createLineLandmarks(context: ThreeContext): ThreePart {
	const {systemManager} = context;
	const looks = Object.fromEntries(Object.entries(LandmarkMaterials).map(([key, look]) => [key, {...look, ...createLook({key, ...look})}]));

	// one mesh has the glass or the metal of a house in every color it comes in
	for (const {tinted, material} of Object.values(looks)) {
		material.vertexColors = !!tinted;
	}

	const plain = new THREE.MeshStandardNodeMaterial({vertexColors: true, roughness: 0.7, side: THREE.DoubleSide});
	const standing: Map<LineLandmark, Standing> = new Map();
	const loading: Set<LineLandmark> = new Set();
	const waits: Map<LineLandmark, number> = new Map();
	let wait = 0;
	let isBusy = false;

	const getGround: GetGround = (x, z) =>
		systemManager.getSystem(TerrainSystem).terrainHeightProvider.getHeightGlobalInterpolated(x, z, true);

	const make = (landmark: LineLandmark, shapes: LandmarkShapes): Standing => {
		const {x, z, scale} = getPlace(landmark);
		const group = new THREE.Group();
		const color = new THREE.Color();
		const meshes = shapes.groups.map(({key, far, only, runs, first, count}) => {
			const own = shapes.position.subarray(first * 3, (first + count) * 3);
			const geometry = new THREE.BufferGeometry();

			geometry.setAttribute('position', new THREE.BufferAttribute(own.slice(), 3));

			if (key) {
				geometry.setAttribute('uv', new THREE.BufferAttribute(
					// its own way: the line does not go along here
					looks[key].lay === 'cast' ? layCast(own, looks[key].tile, () => null) : layPictures(own, looks[key].tile), 2
				));
				looks[key].request();
			}

			if (!key || looks[key].tinted) {
				const colors = new Uint8Array(count * 4);
				let at = 0;

				for (const [name, corners] of runs) {
					// linear, as the shader takes them
					color.set(name);
					const bytes = [color.r, color.g, color.b, 1].map(v => Math.round(v * 255));

					for (const end = at + corners; at < end; at++) {
						colors.set(bytes, at * 4);
					}
				}

				geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
			}

			bend(landmark, geometry);

			const mesh = new THREE.Mesh(geometry, key ? looks[key].material : plain);

			mesh.castShadow = mesh.receiveShadow = true;
			group.add(mesh);

			return {mesh, far, only, count};
		});

		group.position.set(x, 0, z);
		group.scale.setScalar(scale);

		return {group, shapes, meshes, land: null, key: null, walls: []};
	};

	const removeWalls = ({walls}: Standing): void => {
		const solids = systemManager.getSystem(ControlsSystem).collision?.solids;

		walls.splice(0).forEach(wall => solids?.splice(solids.indexOf(wall), 1));
	};

	/** Sets every corner on the land as it is now */
	const settle = function *(landmark: LineLandmark, one: Standing, land: Land): Generator<void> {
		const {x: atX, z: atZ, scale} = getPlace(landmark);
		const {position: shape, groups} = one.shapes;
		const heights = new Float32Array(shape.length / 3);

		for (let i = 0; i < heights.length; i++) {
			const [x, y, z] = [shape[i * 3], shape[i * 3 + 1], shape[i * 3 + 2]];
			const height = y + land.at(x, z);
			const ground = y < Foot ? getGround(atX + x * scale, atZ + z * scale) : null;

			heights[i] = ground === null ? height : Math.min(height, ground / scale - Deep);

			if (i % Many === Many - 1) {
				yield;
			}
		}

		// all at once: half a bridge on new land would be torn
		groups.forEach(({first, count}, k) => {
			const {geometry} = one.meshes[k].mesh;
			const {position} = geometry.attributes;

			for (let i = 0; i < count; i++) {
				position.array[i * 3 + 1] = heights[first + i];
			}

			position.needsUpdate = true;
			bend(landmark, geometry);
			geometry.computeBoundingSphere();
		});
		one.group.visible = true;
		yield;

		const {collision} = systemManager.getSystem(ControlsSystem);

		removeWalls(one);

		if (!landmark.solid) {
			return;
		}

		const size = Config.TileSize;
		const walls: Map<string, number[]> = new Map();

		for (let i = 0; i < heights.length; i += 3) {
			const corners = [0, 1, 2].map(k => [shape[(i + k) * 3], heights[i + k], shape[(i + k) * 3 + 2]]);
			const floor = land.at(corners[0][0], corners[0][2]);
			const [low, high] = [Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[1]))];

			if (low > floor + WalkedInto[1] || high < floor + WalkedInto[0]) {
				continue;
			}

			const placed = corners.map(([x, y, z]) => [atX + x * scale, y * scale, atZ + z * scale]);
			const [cx, cz] = [Math.floor(placed[0][0] / size) * size, Math.floor(placed[0][2] / size) * size];
			const key = `${cx} ${cz}`;

			walls.set(key, walls.get(key) ?? []);
			placed.forEach(([x, y, z]) => walls.get(key).push(x - cx, y, z - cz));
		}

		for (const [key, positions] of walls) {
			const [x, z] = key.split(' ').map(Number);

			one.walls.push({position: {x, z}, extrudedMesh: {positions: new Float32Array(positions)}, instanceBuffers: new Map()});
		}

		collision.solids.push(...one.walls);
	};

	const ask = (landmark: LineLandmark): void => {
		loading.add(landmark);
		fetchPacked(`./landmarks/${landmark.name}.bin.gz`).then(async data => {
			const one = make(landmark, readShapes(data));

			// what is hidden would not be made ready: some of its walls came seconds after the others (#1435)
			await context.warmup.prepare(one.group);
			one.group.visible = false;
			context.world.add(one.group);
			standing.set(landmark, one);
			wait = 0;
		}).catch(error => {
			console.error('landmark:', error);
			waits.set(landmark, RetryAfter);
		}).then(() => loading.delete(landmark));
	};

	const drop = (landmark: LineLandmark, one: Standing): void => {
		standing.delete(landmark);
		Dressed.delete(landmark.name);
		removeWalls(one);
		context.world.remove(one.group);
		one.meshes.forEach(({mesh}) => mesh.geometry.dispose());
	};

	return {
		update(deltaTime: number): void {
			const camera = systemManager.getSystem(SceneSystem).objects.camera.position;
			const isLook = (wait -= deltaTime) <= 0;

			wait = isLook ? Every : wait;

			const getAway = (landmark: LineLandmark): number => {
				const {x, z, scale} = getPlace(landmark);

				return Math.hypot(camera.x - x, camera.y, camera.z - z) / scale;
			};

			// one is set on the land at a time: those not seen yet before those that only get finer land, the nearest first
			const getTurn = (landmark: LineLandmark): number => getAway(landmark) + (standing.get(landmark)?.land === null ? 0 : Later);

			for (const landmark of isLook ? [...LineLandmarks].sort((a, b) => getTurn(a) - getTurn(b)) : LineLandmarks) {
				const away = getAway(landmark);
				const one = standing.get(landmark);

				if (!one) {
					waits.set(landmark, Math.max(0, (waits.get(landmark) ?? 0) - deltaTime));

					if (away < landmark.within && !loading.has(landmark) && !waits.get(landmark)) {
						ask(landmark);
					}

					continue;
				}

				if (away > landmark.within * Drop && !isBusy) {
					drop(landmark, one);
					continue;
				}

				one.group.visible = one.land !== null && context.mapShare < 1;

				for (const {mesh, far, only, count} of one.meshes) {
					const [from, shown] = away < landmark.near + landmark.reach ? [only, count - only] : [0, far];

					mesh.visible = shown > 0;
					mesh.geometry.setDrawRange(from, shown);
				}

				if (!isLook || isBusy) {
					continue;
				}

				const {height0, height1} = systemManager.getSystem(TerrainSystem).areaLoaders;
				const now = `${height0.loadedCount} ${height1.loadedCount}`;
				const isReady = now !== one.land && !!systemManager.getSystem(ControlsSystem).collision;
				const land = isReady ? createLand(landmark, getGround) : null;

				if (land && land.key === one.key) {
					// more of the map's heights, but none below this
					one.land = now;
				} else if (land) {
					isBusy = true;
					context.work.add(function *(): Generator<void> {
						try {
							yield* settle(landmark, one, land);
							one.land = now;
							one.key = land.key;
							Dressed.add(landmark.name);
						} finally {
							isBusy = false;
							// the next one
							wait = 0;
						}
					}, {key: one.group, order: Config.TileSize / 2});
				}
			}
		}
	};
}
