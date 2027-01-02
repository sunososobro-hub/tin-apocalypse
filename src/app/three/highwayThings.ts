import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import ModelLibrary from "~/app/world/ModelLibrary";
import parseGLB, {GLBGeometry} from "~/app/objects/models/parseGLB";
import MapTimeSystem from "~/app/systems/MapTimeSystem";
import SceneSystem from "~/app/systems/SceneSystem";
import TileSystem from "~/app/systems/TileSystem";
import Config from "~/app/Config";
import MathUtils from "~/lib/math/MathUtils";
import {allowAlike} from "~/app/three/drawAlike";
import {isPhone} from "~/app/three/engineChoice";
import HighwayClearing from "~/app/three/highwayClearing";
import HighwayWords, {SignGlow, WordsPlate} from "~/app/three/highwayWords";
import {PoolSides, StreetPower} from "~/app/three/streetLights";
import type {Surface} from "~/app/three/train/surfaces";
import {setViews} from "~/app/three/views";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import {getHighwayRules} from "~/app/world/bridgeRules";
import type {HighwayGlyphs} from "~/lib/scenery/highwayLetters";
import type {HighwayData, HighwaySign} from "~/lib/scenery/highwaySigns";
import placeHighways, {HighwayStand, StandModel} from "~/lib/scenery/highwayStands";

// Draws what stands along the freeways (#1440): models of meshmoor's `highway/`, many of each, in three levels of detail. Where they stand is
// in lib/scenery/highwayStands.ts, the words on the plates are in `highwayWords.ts`

const Folder = 'styles/modern/realistic/highway/';

interface Model {
	file: string;
	/** Meters up to which the full model and the middle one are drawn, and where it ends */
	near: number;
	mid: number;
	end: number;
	/** At most so many of each level */
	room: [near: number, mid: number, far: number];
	/** Turned over to its other side: what begins where the model ends */
	isMirrored?: boolean;
	/** Too small for a shadow anybody sees from the middle distance */
	isSlight?: boolean;
}

const Barrier = {near: 35, mid: 130, end: 700, room: [120, 400, 2000]} as const;
const Tip = {near: 35, mid: 130, end: 500, room: [40, 80, 200], isSlight: true} as const;
const Post = {near: 40, mid: 200, end: 1500, room: [24, 64, 200]} as const;
const Small = {near: 35, mid: 120, end: 450, room: [24, 64, 120], isSlight: true} as const;
const Lamp = {near: 30, mid: 170, end: 1200, room: [24, 160, 800]} as const;

const Models = {
	concreteBarrier: {file: 'concrete_barrier', ...Barrier},
	concreteBarrierEnd: {file: 'concrete_barrier_end', ...Tip},
	steelGuardrail: {file: 'steel_guardrail', ...Barrier},
	steelGuardrailEnd: {file: 'steel_guardrail_end', ...Tip},
	steelGuardrailStart: {file: 'steel_guardrail_end', ...Tip, isMirrored: true},
	gantryLeg: {file: 'gantry_leg', ...Post},
	gantryBay: {file: 'gantry_bay', ...Post, room: [60, 200, 800]},
	signCantilever: {file: 'sign_cantilever', ...Post},
	signGreenLarge: {file: 'sign_green_large', ...Post},
	signGreenMedium: {file: 'sign_green_medium', ...Post},
	signGreenExit: {file: 'sign_green_exit', ...Small, end: 700},
	kilometrePlate: {file: 'kilometre_plate', ...Small},
	speedPlate: {file: 'speed_plate', ...Small},
	highwayLamp: {file: 'highway_lamp', ...Lamp},
	highwayLampDouble: {file: 'highway_lamp_double', ...Lamp}
} as unknown as Record<StandModel, Model>;
const Names = Object.keys(Models) as StandModel[];
const Levels = ['', '_mid', '_far'];
/** The level that comes with the game */
const Bundled = '_mid';

/** A phone shows the finer ones half as far */
const ReachOnPhone = 0.6;
/** Meters the camera goes until the levels are chosen anew, and seconds at least between two times */
const Stride = 8;
const ChooseEvery = 0.2;
/** Meters within which signs are looked up in the data: as far as their barriers go */
const SignsWithin = 1700;
/** Meters within which a plate has its words: the green ones and the small ones. And how many have them at most, the nearest first */
const WordsWithin = {big: 320, small: 120};
const MostWords = 24;
/** Meters: how far from its lamp the light reaches on the road, and above it */
const PoolRadius = 12;
const PoolLift = 0.2;
const LightWithin = 500;

/** What a part of a model is drawn with */
type Look = 'concrete' | 'paint';

interface Batch {
	at: any;
	way: any;
	meshes: any[];
	count: number;
}

const getLook = (material: string): Look => material === 'Concrete' ? 'concrete' : 'paint';

/** For each corner of a model: is it the face of a sign, is it a lamp. Steel is neither. One look for all three is one draw for all three */
function getShine({parts, position, indices}: GLBGeometry): Float32Array {
	const shine = new Float32Array(position.length / 3 * 2);

	for (const {name, start, count} of parts) {
		const part = ['SignFace', 'Lamp'].indexOf(name);

		if (part >= 0) {
			indices.subarray(start, start + count).forEach(i => {
				shine[i * 2 + part] = 1;
			});
		}
	}

	return shine;
}

/** Where the blank plates of a model are, its front and its back: the nodes `face_front` and `face_back` */
const getFaceSpots = ({parts, position, indices}: GLBGeometry): (WordsPlate['spot'] | null)[] => ['face_front', 'face_back'].map(name => {
	const part = parts.find(({node}) => node === name);

	if (!part) {
		return null;
	}

	const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];

	for (const i of indices.subarray(part.start, part.start + part.count)) {
		for (const k of [0, 1, 2]) {
			low[k] = Math.min(low[k], position[i * 3 + k]);
			high[k] = Math.max(high[k], position[i * 3 + k]);
		}
	}

	return {left: low[0], top: high[1], wide: high[0] - low[0], high: high[1] - low[1], out: (low[2] + high[2]) / 2};
});

/** The same model, seen in a mirror along its x axis */
function mirror(glb: GLBGeometry): GLBGeometry {
	const turned = {...glb, position: glb.position.slice(), normal: glb.normal.slice(), indices: glb.indices.slice()};

	for (let i = 0; i < turned.position.length; i += 3) {
		turned.position[i] *= -1;
		turned.normal[i] *= -1;
	}

	for (let i = 0; i < turned.indices.length; i += 3) {
		[turned.indices[i + 1], turned.indices[i + 2]] = [turned.indices[i + 2], turned.indices[i + 1]];
	}

	return turned;
}

function createMaterials({material: {map, normalMap, roughnessMap}}: Surface, scale: any, night: any, power: any): Record<Look, any> {
	const {attribute, cameraViewMatrix, cross, float, mix, normalize, positionGeometry, texture, uv, varying, vec2, vec3, vec4} = TSL;
	const way = attribute('way', 'vec3');
	const out = normalize(vec3(way.z.negate(), 0, way.x));
	const position = attribute('at', 'vec3').add(way.mul(positionGeometry.x)).add(vec3(0, positionGeometry.y.mul(scale), 0)).add(out.mul(positionGeometry.z.mul(scale)));
	const turn = (v: any): any => normalize(way).mul(v.x).add(vec3(0, v.y, 0)).add(out.mul(v.z));
	const normal = varying(turn(attribute('normal', 'vec3'))).normalize();
	const paint = attribute('color', 'vec3');
	const create = (settings: object, side: any = normal): any => {
		const material = new THREE.MeshStandardNodeMaterial(settings);

		material.positionNode = position;
		material.normalNode = cameraViewMatrix.mul(vec4(side, 0)).xyz.normalize();

		return material;
	};

	const along = varying(normalize(way));
	const bump = normalMap ? texture(normalMap, uv()).xy.mul(2).sub(1) : vec2(0);
	const concrete = create({}, normal.add(along.mul(bump.x)).add(cross(normal, along).mul(bump.y)).normalize());

	concrete.colorNode = vec4(texture(map, uv()).rgb.mul(paint), 1);
	concrete.roughnessNode = roughnessMap ? texture(roughnessMap, uv()).g : float(0.9);

	// there is nothing around for the zinc to mirror: as much of a metal as it is, it would be black
	const painted = create({roughness: 0.5});
	const shine = attribute('shine', 'vec2');

	painted.colorNode = vec4(mix(paint, vec3(1, 0.96, 0.88), shine.y), 1);
	painted.metalnessNode = float(0.25).mul(float(1).sub(shine.x).sub(shine.y));
	painted.emissiveNode = paint.mul(night).mul(SignGlow).mul(shine.x).add(vec3(1, 0.8, 0.5).mul(power).mul(4).mul(shine.y));

	return {concrete, paint: painted};
}

/** @param wall the concrete of the barriers, which the viaducts of the train have too */
export default async function createHighwayThings(context: ThreeContext, wall: Surface): Promise<ThreePart> {
	const {systemManager, work} = context;
	const rules = getHighwayRules(location.search);
	const isSmall = isPhone();
	const reach = isSmall ? ReachOnPhone : 1;
	/** `night`: 1 once the sun is down. `power`: the same where the lamps burn */
	const [scale, night, power] = [1, 0, 0].map(value => TSL.uniform(value));
	const looks = createMaterials(wall, scale, night, power);
	const load = async (file: string, level: string): Promise<GLBGeometry> => parseGLB(await ModelLibrary.loadRemote(`${Folder}${file}${level}.glb`, level !== Bundled));
	// without the library there is only the middle one
	const loaded = Names.map(name => Promise.all(Levels.map(level => load(Models[name].file, level).catch(() => load(Models[name].file, Bundled)))));
	const words = new HighwayWords(night);
	const fetchOwn = async <T>(file: string): Promise<T> => {
		const response = await fetch(`./${file}`);

		if (!response.ok) {
			throw new Error(`${file}: ${response.status}`);
		}

		return response.json();
	};
	const data = Promise.all([fetchOwn<HighwayData>('highways.json'), fetchOwn<HighwayGlyphs>('highwayGlyphs.json')]);
	const group = new THREE.Group();
	const batches = new Map<string, Batch>();
	const clearing = new HighwayClearing(context.heights);
	let signs: HighwayData = null;

	wall.request();

	const createBatch = (glb: GLBGeometry, room: number, hasShadow: boolean): Batch => {
		const create = (size: number): any => {
			const list = new THREE.InstancedBufferAttribute(new Float32Array(room * size), size);

			list.setUsage(THREE.DynamicDrawUsage);

			return list;
		};
		const batch: Batch = {at: create(3), way: create(3), meshes: [], count: 0};
		const shared = ([['position', glb.position, 3], ['normal', glb.normal, 3], ['color', glb.color, 3], ['uv', glb.uv, 2], ['shine', getShine(glb), 2]] as const)
			.map(([name, array, size]) => [name, new THREE.BufferAttribute(array, size)] as const);
		const parts = new Map<Look, number[]>();

		for (const {name, start, count} of glb.parts) {
			const look = getLook(name);

			parts.set(look, [...parts.get(look) ?? [], ...glb.indices.subarray(start, start + count)]);
		}

		for (const [look, index] of parts) {
			const geometry = new THREE.InstancedBufferGeometry();

			shared.forEach(([name, attribute]) => geometry.setAttribute(name, attribute));
			geometry.setAttribute('at', batch.at);
			geometry.setAttribute('way', batch.way);

			geometry.setIndex(index);
			geometry.instanceCount = 0;

			const mesh = new THREE.Mesh(geometry, looks[look]);

			// they are put in their places by the graphics card: nothing here knows where they are
			mesh.frustumCulled = false;
			mesh.castShadow = hasShadow;
			mesh.receiveShadow = true;
			mesh.name = 'highways';
			allowAlike(mesh);
			setViews(mesh, 0);
			batch.meshes.push(mesh);
		}

		return batch;
	};

	const faces = new Map<StandModel, ReturnType<typeof getFaceSpots>>();

	(await Promise.all(loaded)).forEach((levels, i) => levels.forEach((glb, level) => {
		const {room, isMirrored, isSlight} = Models[Names[i]];

		if (!level) {
			faces.set(Names[i], getFaceSpots(glb));
		}

		batches.set(`${Names[i]}${level}`, createBatch(isMirrored ? mirror(glb) : glb, room[level], level < (isSlight ? 1 : 2)));
	}));

	// one of each look, so that no shader is made in the middle of the game
	for (const look of Object.keys(looks) as Look[]) {
		const sample = [...batches.values()].flatMap(({meshes}) => meshes).find(({material, castShadow}) => material === looks[look] && castShadow);

		setViews(sample, 15);
		await context.warmup.prepare(sample);
		setViews(sample, 0);
	}

	await words.prepare(context.warmup);
	batches.forEach(({meshes}) => meshes.forEach(mesh => group.add(mesh)));
	group.add(words.group);
	context.world.add(group);
	data.then(([came, glyphs]) => {
		signs = came;
		words.glyphs = glyphs;
		drawn = 0;
	}).catch(error => console.error('signs of the freeways:', error));

	let stands: HighwayStand[] = [];
	let drawn = 0;
	let isBusy = false;
	let isNew = false;
	let wait = 0;
	const chosen = {x: NaN, y: NaN, z: NaN};

	const getCamera = (): {x: number; y: number; z: number} => {
		const {x, y, z} = systemManager.getSystem(SceneSystem).objects.camera.position;

		return {x, y, z};
	};

	/** The lights of the lamps and their patches on the road, for streetLights.ts */
	const putLights = function *(around: {x: number; z: number}): Generator<void> {
		const {decks, scale: meter} = context.highways;
		const lamps = stands.filter(({model, x, z}) => model.startsWith('highwayLamp') && Math.hypot(x - around.x, z - around.z) < LightWithin * meter);
		const heads: number[] = [];
		const pools: number[] = [];

		for (const [i, {model, x, y, z, along}] of lamps.entries()) {
			for (const side of model === 'highwayLampDouble' ? [1, -1] : [1]) {
				// 2.36 m out at 12.36 m, `head` of its sockets
				const [hx, hz] = [x - along[2] * 2.36 * side, z + along[0] * 2.36 * side];

				heads.push(hx - around.x, y + 12.3 * meter, hz - around.z);

				const isHigh = decks.getHeights(hx, hz).some(h => Math.abs(h - y) < 2 * meter);

				for (let k = 0; k < PoolSides ** 2; k++) {
					const [dx, dz] = [Math.floor(k / PoolSides), k % PoolSides].map(v => (v / (PoolSides - 1) * 2 - 1) * PoolRadius * meter);
					let [px, pz, height] = [hx + dx, hz + dz, y];

					if (isHigh) {
						// not past the edge of the bridge
						for (const share of [1, 0.75, 0.5, 0.25, 0]) {
							[px, pz] = [hx + dx * share, hz + dz * share];

							const on = decks.getHeights(px, pz).find(h => Math.abs(h - y) < 2 * meter);

							if (on !== undefined) {
								height = on;
								break;
							}
						}
					} else if (context.heights.isKnown(px, pz)) {
						height = context.heights.getHeightAt(px, pz);
					}

					pools.push(px - around.x, height + PoolLift * meter, pz - around.z);
				}
			}

			if (i % 10 === 9) {
				yield;
			}
		}

		context.highwayLamps = {
			version: (context.highwayLamps?.version ?? 0) + 1, position: {x: around.x, z: around.z}, heads: new Float32Array(heads), pools: new Float32Array(pools)
		};
	};

	const place = function *(): Generator<void> {
		const {edges, decks, scale: meter, version} = context.highways;
		const camera = getCamera();
		const near: {x: number; z: number; sign: HighwaySign}[] = [];
		const junctions: {x: number; z: number}[] = [];

		try {
			if (signs) {
				const {lat, lon} = MathUtils.meters2degrees(camera.x, camera.z);
				const [up, aside] = [SignsWithin / 110574 * 1e5, SignsWithin / 111320 / Math.cos(lat * Math.PI / 180) * 1e5];
				const isNear = ([e, n]: readonly number[]): boolean => Math.abs(e - lon * 1e5) < aside && Math.abs(n - lat * 1e5) < up;
				const toMap = ([e, n]: readonly number[]): {x: number; z: number} => {
					const {x, y} = MathUtils.degrees2meters(n / 1e5, e / 1e5);

					return {x, z: y};
				};

				near.push(...signs.signs.filter(isNear).map(sign => ({...toMap(sign), sign})));
				junctions.push(...signs.junctions.filter(isNear).map(toMap));
				yield;
			}

			const tiles = new Set([...systemManager.getSystem(TileSystem).tiles.values()].filter(tile => tile.extrudedMesh)
				.map(({position: {x, z}}) => `${Math.round(x / Config.TileSize)} ${Math.round(z / Config.TileSize)}`));
			const steps = placeHighways({
				edges, decks, scale: meter, rules, data: signs, signs: near, junctions,
				isLoaded: (x, z) => tiles.has(`${Math.floor(x / Config.TileSize + 0.001)} ${Math.floor(z / Config.TileSize + 0.001)}`)
			});

			stands = yield* steps;
			scale.value = meter;
			isNew = true;
			yield;

			if (StreetPower.isOn || rules.lampsBurn) {
				yield* putLights(camera);
			}

			yield* clearing.fill(edges);
		} finally {
			drawn = version;
			isBusy = false;
		}
	};

	/** Hands each thing to its level. The nearest plates get words */
	const choose = (camera: {x: number; y: number; z: number}): void => {
		const meter = scale.value;
		const plates: (WordsPlate & {away: number})[] = [];

		batches.forEach(batch => {
			batch.count = 0;
		});

		for (const {model, x, y, z, along, face} of stands) {
			const {near, mid, end, room} = Models[model];
			const away = Math.hypot(x - camera.x, y - camera.y, z - camera.z) / meter;

			if (away > end * (isSmall ? 0.75 : 1)) {
				continue;
			}

			const level = away < near * reach ? 0 : away < mid * reach ? 1 : 2;
			const batch = batches.get(`${model}${level}`);

			if (batch.count >= room[level]) {
				continue;
			}

			batch.at.array.set([x - camera.x, y, z - camera.z], batch.count * 3);
			batch.way.array.set(along, batch.count * 3);

			if (face && away < (face.shape === 'green' ? WordsWithin.big : WordsWithin.small) * reach) {
				const isFront = -along[2] * (camera.x - x) + along[0] * (camera.z - z) > 0;
				const spot = faces.get(model)[isFront ? 0 : 1];

				// from behind only the kilometres have a face
				if (spot) {
					plates.push({x, y, z, along, face, spot, isFront, away});
				}
			}

			batch.count++;
		}

		words.show(plates.sort((a, b) => a.away - b.away).slice(0, MostWords), meter);

		batches.forEach(({at, way, meshes, count}, key) => {
			if (count) {
				[at, way].forEach(list => {
					list.needsUpdate = true;
				});
			}

			for (const mesh of meshes) {
				mesh.geometry.instanceCount = count;
				mesh.position.set(camera.x, 0, camera.z);
				setViews(mesh, count ? key.endsWith('2') ? 1 : 15 : 0);
			}
		});
	};

	return {
		update(deltaTime: number): void {
			const up = -systemManager.getSystem(MapTimeSystem).sunDirection.y;

			night.value = THREE.MathUtils.clamp(-up / 0.07, 0, 1);
			power.value = StreetPower.isOn || rules.lampsBurn ? night.value : 0;
			wait -= deltaTime;
			clearing.update(deltaTime, getCamera());

			if (context.highways && !isBusy && context.highways.version !== drawn) {
				isBusy = true;
				work.add(place, {key: group, order: Config.TileSize / 2});
			} else if (!context.highways && stands.length) {
				stands = [];
				isNew = true;
			}

			if (wait > 0) {
				return;
			}

			const camera = getCamera();

			if (isNew || Math.hypot(camera.x - chosen.x, camera.y - chosen.y, camera.z - chosen.z) > Stride * scale.value) {
				isNew = false;
				wait = ChooseEvery;
				Object.assign(chosen, camera);
				choose(camera);
			}
		}
	};
}
