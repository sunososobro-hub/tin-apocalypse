import * as THREE from 'three/webgpu';
import letGo from "~/app/three/letGo";
import * as TSL from 'three/tsl';
import Tile from "~/app/objects/Tile";
import MapTimeSystem from "~/app/systems/MapTimeSystem";
import SceneSystem from "~/app/systems/SceneSystem";
import {isPhone} from "~/app/three/engineChoice";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import {Tuning} from "~/lib/game/tuning";
import {getHighwayRules} from "~/app/world/bridgeRules";
import ModelLibrary from "~/app/world/ModelLibrary";

/** For the story: the power is cut, no street lamp burns */
export const StreetPower = {isOn: false};

/** Of the light on the ground. Meters */
const PoolRadius = 7;
/** Over the sidewalk, which lies a little above the ground */
const PoolLift = 0.2;
/** Squares along one side of the patch of light, so that it follows a slope */
const PoolSteps = 4;
const LampColor = [1, 0.66, 0.34];
/** Real lights for the lamps nearest to what is looked at; all others only glow. Their number never changes: that would rebuild shaders */
const RealLights = 4;
const RealLightsOnPhone = 2;
const RealLightReach = 20;
/** How far ahead of the camera the lamps with a real light are looked for */
const LookAhead = 10;
/** Seconds between two choices of those lamps */
const ChooseEvery = 0.25;

/** Seconds between two times the lamps of all tiles are put into one mesh */
const JoinEvery = 1;

interface Lamps {
	tile: Tile;
	/** The posts of the tile: x, y, z, scale and turn each */
	posts: Float32Array;
	/** Heads in tile coordinates: x, y, z per lamp */
	heads: Float32Array;
	/** The patches of light on the ground, in tile coordinates too: `PoolCorners` for each lamp */
	pools: Float32Array;
}

const PoolCorners = (PoolSteps + 1) ** 2;

/** The lamps of the freeways (#1440), from three/highwayThings.ts: they burn by the same rules */
export interface HighwayLamps {
	version: number;
	/** Map units: what heads and corners are counted from */
	position: {x: number; z: number};
	/** x, y, z of each light, and of the corners of its patch on the road, in rows of `PoolSides` */
	heads: Float32Array;
	pools: Float32Array;
}

/** Corners along one side of a patch of light */
export const PoolSides = PoolSteps + 1;

/** Street lamps burning after sunset (#296). The posts are instances like any other; this adds only their light */
export default function createStreetLights(context: ThreeContext): ThreePart {
	const {systemManager, heights} = context;
	const {positionGeometry, attribute, uv, vec3, vec4, uniform, cameraViewMatrix, cameraProjectionMatrix, modelWorldMatrix} = TSL;
	const strength = uniform(0);
	/** Stands for the tile of all lamps of the freeways */
	const highway = {position: {x: 0, z: 0}} as Tile;
	const hasHighwayPower = getHighwayRules(location.search)?.lampsBurn ?? false;
	const poolStrength = uniform(Tuning.light.streetPoolStrength);
	const tiles: Map<Tile, Lamps> = new Map();
	const color = vec3(...LampColor);

	const createMaterial = (): any => {
		const material = new THREE.MeshBasicNodeMaterial();

		material.transparent = true;
		material.depthWrite = false;
		material.blending = THREE.AdditiveBlending;
		// The air would add its own colour over the whole square
		material.fog = false;

		return material;
	};
	/** 1 in the middle of the square, 0 from the rim on */
	const falloff = uv().sub(0.5).length().mul(2).oneMinus().max(0);

	const glow = createMaterial();
	// A square around the head that always faces the camera
	const inView = cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(attribute('head', 'vec3'), 1));
	glow.vertexNode = cameraProjectionMatrix.mul(inView.add(vec4(positionGeometry.xy, 0, 0)));
	glow.colorNode = color.mul(2.5);
	glow.opacityNode = falloff.pow(3).add(falloff.step(0.78).mul(0.8)).mul(strength);

	const pool = createMaterial();
	pool.polygonOffset = true;
	pool.polygonOffsetFactor = -2;
	pool.colorNode = color;
	pool.opacityNode = falloff.pow(2).mul(poolStrength).mul(strength);

	/** The patches of a tile. `posts`: height of the foot of each */
	const getPools = (tile: Tile, heads: Float32Array, posts: number[]): Float32Array => {
		const row = PoolSteps + 1;
		const pools = new Float32Array(posts.length * PoolCorners * 3);

		for (let i = 0; i < posts.length * PoolCorners; i++) {
			const lamp = Math.floor(i / PoolCorners);
			const corner = i % PoolCorners;
			const x = heads[lamp * 3] + (Math.floor(corner / row) / PoolSteps * 2 - 1) * PoolRadius;
			const z = heads[lamp * 3 + 2] + (corner % row / PoolSteps * 2 - 1) * PoolRadius;
			const [wx, wz] = [tile.position.x + x, tile.position.z + z];

			pools.set([x, (heights.isKnown(wx, wz) ? heights.getHeightAt(wx, wz) : posts[lamp]) + PoolLift, z], i * 3);
		}

		return pools;
	};

	const createGlow = (heads: Float32Array): any => {
		const square = new THREE.PlaneGeometry(1.8, 1.8);
		const geometry = new THREE.InstancedBufferGeometry();

		geometry.index = square.index;
		geometry.setAttribute('position', square.attributes.position);
		geometry.setAttribute('uv', square.attributes.uv);
		geometry.setAttribute('head', new THREE.InstancedBufferAttribute(heads, 3));
		geometry.instanceCount = heads.length / 3;

		return geometry;
	};

	const createPools = (position: Float32Array): any => {
		const row = PoolSteps + 1;
		const uvs = new Float32Array(position.length / 3 * 2);
		const index: number[] = [];

		for (let i = 0; i < position.length / 3; i++) {
			const [a, b] = [Math.floor(i % PoolCorners / row), i % PoolCorners % row];

			uvs.set([a / PoolSteps, b / PoolSteps], i * 2);

			if (a < PoolSteps && b < PoolSteps) {
				index.push(i, i + 1, i + row, i + 1, i + row + 1, i + row);
			}
		}

		const geometry = new THREE.BufferGeometry();

		geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
		geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
		geometry.setIndex(index);

		return geometry;
	};

	/** The freeways may have power of their own: `highways.lampsBurn` of config.json */
	const isLit = (tile: Tile): boolean => StreetPower.isOn || tile === highway && hasHighwayPower;
	/** All lamps of the map: two draws, and not two for each tile */
	const meshes: any[] = [];
	let isJoined = true;
	let sinceJoin = 0;

	const joinLamps = (): void => {
		const all = Array.from(tiles.values()).filter(({tile}) => isLit(tile));
		const origin = {x: context.pivot.x, z: context.pivot.y};
		const join = (get: (lamps: Lamps) => Float32Array): Float32Array => {
			const joined = new Float32Array(all.reduce((sum, lamps) => sum + get(lamps).length, 0));
			let at = 0;

			for (const lamps of all) {
				const part = get(lamps);
				const [dx, dz] = [lamps.tile.position.x - origin.x, lamps.tile.position.z - origin.z];

				for (let i = 0; i < part.length; i += 3) {
					joined[at++] = part[i] + dx;
					joined[at++] = part[i + 1];
					joined[at++] = part[i + 2] + dz;
				}
			}

			return joined;
		};
		const geometries = [createPools(join(({pools}) => pools)), createGlow(join(({heads}) => heads))];

		geometries.forEach((geometry, i) => {
			if (!meshes[i]) {
				const mesh = new THREE.Mesh(geometry, [pool, glow][i]);

				mesh.name = 'streetLights';
				// The glow is moved in the shader, a bounding sphere would not know
				mesh.frustumCulled = false;
				meshes[i] = mesh;
				context.warmup.prepare(mesh).then(() => context.world.add(mesh));
			} else {
				meshes[i].geometry.dispose();
				meshes[i].geometry = geometry;
			}

			meshes[i].position.set(origin.x, 0, origin.z);
		});
	};

	const lights: any[] = [];

	for (let i = 0; i < (isPhone() ? RealLightsOnPhone : RealLights); i++) {
		const light = new THREE.PointLight(new THREE.Color(...LampColor), 0, RealLightReach, 1.5);

		lights.push(light);
		context.world.add(light);
	}

	const ahead = new THREE.Vector3();
	let sinceChoice = ChooseEvery;
	let highwayLamps = 0;

	const chooseLights = (): void => {
		const {x, z} = systemManager.getSystem(SceneSystem).objects.camera.position;

		context.camera.getWorldDirection(ahead);

		const [lookX, lookZ] = [x + ahead.x * LookAhead, z + ahead.z * LookAhead];
		const nearest: {x: number; y: number; z: number; distance: number}[] = [];

		for (const {tile, heads} of tiles.values()) {
			if (!isLit(tile)) {
				continue;
			}

			for (let i = 0; i < heads.length; i += 3) {
				const [wx, wz] = [tile.position.x + heads[i], tile.position.z + heads[i + 2]];
				const distance = Math.hypot(wx - lookX, wz - lookZ);

				if (nearest.length < lights.length || distance < nearest[nearest.length - 1].distance) {
					nearest.push({x: wx, y: heads[i + 1], z: wz, distance});
					nearest.sort((a, b) => a.distance - b.distance);
					nearest.length = Math.min(nearest.length, lights.length);
				}
			}
		}

		lights.forEach((light, i) => {
			if (nearest[i]) {
				light.position.set(nearest[i].x, nearest[i].y - 0.4, nearest[i].z);
			}

			light.userData.hasLamp = !!nearest[i];
		});
	};

	/** Where the light leaves the model, in its own metres: it comes with the model (#525). Until then nothing burns */
	let head: number[] = null;

	const setLamps = (tile: Tile, posts: Float32Array): void => {
		// x, y, z, scale and turn per post
		const count = posts.length / 5;
		const heads = new Float32Array(count * 3);
		const feet: number[] = [];
		const [side, up, out] = head ?? [0, 0, 0];

		for (let i = 0; i < count; i++) {
			const [x, y, z, scale, turn] = posts.subarray(i * 5, i * 5 + 5);
			const [sin, cos] = [Math.sin(turn) * scale, Math.cos(turn) * scale];

			heads.set([x + side * cos + out * sin, y + up * scale, z + out * cos - side * sin], i * 3);
			feet.push(y);
		}

		tiles.set(tile, {tile, posts, heads: head ? heads : new Float32Array(0), pools: head ? getPools(tile, heads, feet) : new Float32Array(0)});
		isJoined = false;
	};

	ModelLibrary.loadModel('streetLamp').then(model => {
		// its line in the config can say otherwise
		head = (ModelLibrary.getSockets('streetLamp').head ?? model.sockets?.head)?.[0] ?? null;

		if (!head) {
			console.warn('The street lamp has no mount for its light');
		}

		for (const {tile, posts} of Array.from(tiles.values()).filter(({tile}) => tile !== highway)) {
			setLamps(tile, posts);
		}
	}).catch(e => console.warn('No street lamp, no light', e));

	return {
		update(deltaTime: number): void {
			// The sun sinks below the horizon: the lamps come on over the next four degrees
			const up = -systemManager.getSystem(MapTimeSystem).sunDirection.y;
			const night = StreetPower.isOn || hasHighwayPower && tiles.has(highway) ? THREE.MathUtils.clamp(-up / 0.07, 0, 1) : 0;

			strength.value = night;
			poolStrength.value = Tuning.light.streetPoolStrength;
			sinceChoice += deltaTime;

			if (night > 0 && sinceChoice >= ChooseEvery) {
				sinceChoice = 0;
				chooseLights();
			}

			for (const light of lights) {
				light.intensity = light.userData.hasLamp ? night * Tuning.light.streetLampPower : 0;
			}

			if (context.highwayLamps && context.highwayLamps.version !== highwayLamps) {
				const {version, position, heads, pools} = context.highwayLamps;

				highwayLamps = version;
				(highway.position as {x: number; z: number}) = position;
				tiles.set(highway, {tile: highway, posts: new Float32Array(0), heads, pools});
				isJoined = false;
			}

			sinceJoin += deltaTime;

			if (head && night > 0 && !isJoined && (sinceJoin >= JoinEvery || tiles.size === 0)) {
				isJoined = true;
				sinceJoin = 0;
				joinLamps();
			}

			for (const mesh of meshes) {
				mesh.visible = night > 0 && tiles.size > 0;
			}
		},
		addTile(tile: Tile): void {
			const instances = tile.instanceBuffers.get('streetLamp')?.rawLOD0;

			if (!instances || instances.length === 0) {
				return;
			}

			setLamps(tile, instances.slice());
		},
		removeTile(tile: Tile): void {
			isJoined = !tiles.delete(tile) && isJoined;
		}
	};
}
