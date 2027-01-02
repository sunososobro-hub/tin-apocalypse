import * as THREE from 'three/webgpu';
import ControlsSystem from "~/app/systems/ControlsSystem";
import PeopleSystem from "~/app/systems/PeopleSystem";
import RideSystem from "~/app/systems/RideSystem";
import StreetSystem from "~/app/systems/StreetSystem";
import {device} from "~/app/device";
import startRecord from "~/app/startRecord";
import {isPhone} from "~/app/three/engineChoice";
import {createPackedGeometry} from "~/app/three/geometry";
import {GroundKind} from "~/app/three/projectedRuns";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import type {GroundMarks} from "~/app/three/snow";
import type {WetShore} from "~/app/three/surf";
import {GroundLayout, packGround} from "~/app/three/vertexPacking";
import type {ImprintKit} from "./marks/imprintKit";
import MarkedLand from "./marks/markedLand";
import getMarksQuality from "./marks/marksQuality";
import {FeetWatch, OwnSteps, Rolling, Tread, WheelWatch} from "./marks/treads";
import {CarKind, CarKinds} from "~/lib/game/cars";
import MathUtils from "~/lib/math/MathUtils";

/** Milliseconds between two looks for snow and sand */
const LookEvery = 250;
/** So near to snow or sand the ground gets ready for marks: farther than the picture of them reaches, so nobody sees it change. Map units */
const Reach = {high: 24, low: 14};
/** The same around the waves that come ashore */
const WetReach = 60;
/** Who is farther away than that leaves none, meters */
const TreadReach = {high: 13, low: 7};
/** Treads wait for each other that long, seconds: each time some are pressed the whole picture is drawn */
const Gather = 0.1;
/** But a tyre is never that far ahead of its own track, meters */
const LongestLag = 0.6;
/** What treads higher above the land than this stands on a floor or a bridge, meters */
const OnLand = 0.45;

const ScooterWheel = {left: 0, ahead: 0.36, width: 0.1};
/** Two wheels side by side on trucks are one wide one */
const TyreWidth = 0.2;

const wheelsOf: Map<CarKind, Rolling['wheels']> = new Map();

function getCarWheels(kind: CarKind): Rolling['wheels'] {
	if (!wheelsOf.has(kind)) {
		wheelsOf.set(kind, kind.axles.flatMap(({at: [outer, , ahead], inner = outer}) => [1, -1].map(side => ({
			left: side * (outer + inner) / 2, ahead, width: TyreWidth + outer - inner
		}))));
	}

	return wheelsOf.get(kind);
}

/**
 * Feet and tyres leave marks in snow and sand (#1337). All who tread come in here, and only where there is something to sink into: elsewhere the
 * ground has its usual materials, which know nothing of marks, and there are no pictures. Near snow or sand both are changed for some that do
 */
export default function createGroundMarks(context: ThreeContext): ThreePart {
	const {camera, pivot, heights, materials, renderer, snow, systemManager, view, warmup, work, openableLand: land} = context;
	const quality = getMarksQuality(location.search, isPhone(), device === 'weak' || startRecord.isLight);

	// without the one mesh of the land (`seenOnce.ts`) there is nothing to change
	if (quality === 'off' || !land) {
		return {};
	}

	const ground = new MarkedLand(snow, work, (x, z) => [x - pivot.x + view.patternOffset.value.x, z - pivot.y + view.patternOffset.value.y]);
	const plain = land.material;
	const feet = new FeetWatch();
	const own = new OwnSteps();
	const wheels = new WheelWatch();
	const origin = {x: NaN, y: NaN};
	let lastLook = -Infinity;
	let isNear = false;
	let isOn = false;
	let kit: ImprintKit = null;
	let surface: any = null;
	/** Two of them: what may be left out above a ditch costs more to draw */
	let lands: {closed: any; open: any} = {closed: null, open: null};
	/** The shore that `surface` and `lands` get wet on, see surf.ts */
	let wet: WetShore = undefined;
	let isLoading = false;
	let waiting: Tread[] = [];
	let waited = 0;

	const prepare = async (geometry: any, material: any): Promise<any> => {
		const sample = new THREE.Mesh(geometry, material);

		sample.frustumCulled = false;
		sample.receiveShadow = true;
		await warmup.prepare(sample);

		return material;
	};

	const load = async (): Promise<void> => {
		isLoading = true;

		try {
			const made = kit ?? (await import('./marks/imprintKit')).default(quality, view.sun);
			const {shore} = context;
			const marks: GroundMarks = {lay: made.lay, soak: shore?.soak};
			const corners = 3;
			const flat = packGround({
				positionBuffer: new Float32Array(corners * 3), normalBuffer: new Float32Array(corners * 3),
				uvBuffer: new Float32Array(corners * 2), textureIdBuffer: new Uint8Array(corners)
			} as Parameters<typeof packGround>[0], {kind: GroundKind.Surface, start: 0, count: corners});

			const nextSurface = await prepare(createPackedGeometry(flat, GroundLayout), materials.createSurface(marks));
			const next = {closed: await prepare(land.geometry, materials.createTerrain(false, marks)), open: null as any};

			if (!kit) {
				made.imprint.warmUp(renderer);
			}

			surface = nextSurface;
			lands = next;
			wet = shore;
			kit = made;
			isLoading = false;
			next.open = await prepare(land.geometry, materials.createTerrain(true, marks));
		} catch (e) {
			// the ground stays as it is, and is not asked again
			console.warn('No marks in snow and sand', e);
		}
	};

	const turn = (on: boolean): void => {
		isOn = on;
		waiting = [];
		own.forget();
		kit.imprint.set({on});
		kit.live.value = 0;

		if (!on) {
			land.material = plain;
			context.wearSurface(null);
		}
	};

	/** Who is on foot or drives, and where; null from the air */
	const getMiddle = (): {x: number; z: number} | null => {
		const controls = systemManager.getSystem(ControlsSystem);

		return controls.walkState !== 'walking' ? null : controls.ride?.state ?? controls.thrown ?? controls.personPosition;
	};

	const getVehicles = (): Rolling[] => {
		const {driven} = systemManager.getSystem(RideSystem);
		const scale = getScale(pivot.x);
		const rolling: Rolling[] = systemManager.getSystem(StreetSystem).cars
			.filter(({car, isParked}) => !isParked && car !== driven?.vehicle)
			.map(({car, x, y, z, heading}) => ({who: car, x, y, z, heading, scale, wheels: getCarWheels(CarKinds[car.kind])}));

		if (driven) {
			const {vehicle, pose, spec} = driven;
			const isCar = vehicle.type === 'car';
			const {collision} = systemManager.getSystem(ControlsSystem);

			rolling.push({
				who: vehicle, x: pose.x, z: pose.z, heading: pose.heading, scale,
				// on a bridge, or on the land below it
				y: collision.followDeck(pose, pose.x, pose.z, heights.getHeightAt(pose.x, pose.z)),
				wheels: isCar ? getCarWheels(CarKinds[vehicle.kind]) :
					[1, -1].map(end => ({...ScooterWheel, ahead: ScooterWheel.ahead * spec.length * end}))
			});
		}

		return rolling;
	};

	const findTreads = (middle: {x: number; z: number}, seconds: number): Tread[] => {
		const controls = systemManager.getSystem(ControlsSystem);
		const {cast} = systemManager.getSystem(PeopleSystem);
		const scale = getScale(middle.x);
		const reach = TreadReach[quality] * scale;
		const treads = feet.look(cast?.onFeet ?? [], middle, reach);

		if (!controls.isBusy && !cast?.showsPlayer) {
			treads.push(...own.look({x: middle.x, z: middle.z, y: controls.feetHeight}, controls.isFootfall, seconds, scale));
		} else {
			own.forget();
		}

		treads.push(...wheels.look(getVehicles(), middle, reach));

		return treads;
	};

	/** All that treads goes through here */
	const press = (tread: Tread, scale: number): void => {
		const {x, z, y, from, ...shape} = tread;

		if (Math.abs(y - heights.getHeightAt(x, z)) > OnLand * scale) {
			return;
		}

		const kind = ground.getKind(x, z);

		if (kind) {
			kit.imprint.stamp({
				...shape, x: x - pivot.x, z: z - pivot.y, surface: kind, ...(from && {from: [from[0] - pivot.x, from[1] - pivot.y] as [number, number]})
			});
		}
	};

	context.isSoft = (x, z): boolean => isOn && ground.getKind(x, z) !== null;

	return {
		addTile: (tile, _, pieces): void => ground.add(tile, pieces),
		removeTile: (tile): void => ground.remove(tile),
		update: (seconds: number): void => {
			const middle = getMiddle();
			const now = performance.now();

			if (now - lastLook > LookEvery || !middle) {
				lastLook = now;
				isNear = !!middle && ground.isNear(middle.x, middle.z, Reach[quality]);
			}

			const isWet = !!context.shore?.isOn();
			const isNeeded = isNear || isWet;

			if ((isNeeded && !kit || isWet && wet !== context.shore) && !isLoading) {
				load();
			}

			if (!kit) {
				return;
			}

			if (isNeeded !== isOn) {
				turn(isNeeded);
			}

			if (!isOn) {
				return;
			}

			// `trenches.ts` has chosen before this: an opening stays open
			const isOpen = view.opening.isOn.value > 0.5;

			if (!isOpen || lands.open) {
				land.material = isOpen ? lands.open : lands.closed;
			}

			// from the air only the sea leaves something
			const {x, z} = middle ?? {x: camera.position.x + pivot.x, z: camera.position.z + pivot.y};

			context.wearSurface(surface, x, z, isWet ? WetReach : Reach[quality]);

			if (!middle) {
				return;
			}

			if (origin.x !== pivot.x || origin.y !== pivot.y) {
				Object.assign(origin, {x: pivot.x, y: pivot.y});
				kit.imprint.setOrigin(pivot.x, pivot.y);
			}

			const scale = getScale(middle.x);

			waiting.push(...findTreads(middle, seconds));
			waited = waiting.length > 0 ? waited + seconds : 0;

			if (waited >= Gather || waiting.some(({x, z, from}) => from && Math.hypot(x - from[0], z - from[1]) > LongestLag * scale)) {
				waiting.forEach(tread => press(tread, scale));
				waiting = [];
				waited = 0;
			}

			kit.imprint.update(renderer, seconds, {x: middle.x - pivot.x, z: middle.z - pivot.y});
			kit.live.value = kit.imprint.stats().empty ? 0 : 1;
		}
	};
}

const getScale = (x: number): number => MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(x, 0).lat);
