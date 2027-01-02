import System from "../System";
import SceneSystem from "./SceneSystem";
import TerrainSystem from "./TerrainSystem";
import TileSystem from "./TileSystem";
import ControlsSystem from "./ControlsSystem";
import PeopleSystem from "./PeopleSystem";
import RideSystem, {Owned} from "./RideSystem";
import GenericInstancedObject from "../objects/GenericInstancedObject";
import ModelManager, {ModelSourceBuffers} from "../objects/models/ModelManager";
import loadRiders, {loadMotorcyclists, MotorcyclistCount, MotorcyclistModels, Riders} from "../world/street/riders";
import getStance from "../world/street/stance";
import ModelLibrary from "../world/ModelLibrary";
import {isPhone} from "../three/engineChoice";
import AABB3D from "~/lib/math/AABB3D";
import MathUtils from "~/lib/math/MathUtils";
import Vec3 from "~/lib/math/Vec3";
import getMapmoor from "~/lib/mapmoor";
import {
	createLane, drive, getFootprint, isMountainRoad, isOnRoad, Lane, place, placeCar, Placed, RoadLine, ScooterKinds, Shown,
	setTrafficShare, unpackRoads, Vehicle
} from "../../lib/game/traffic";
import {createKept, KeptRide} from "../../lib/game/ownRide";
import LaneTraffic, {Beyond, LaneTile, Level, Track} from "../../lib/game/laneTraffic";
import {isFlowing, keepLevel} from "../../lib/game/freeFlow";
import HighwayTraffic, {HighwayMargin, HighwayTile} from "../../lib/game/highway";
import {createParked, MostParked, MostParkedOnPhone, pickParked} from "../../lib/game/parking";
import {isOverlapping, isSameWay} from "../../lib/game/footprint";
import {CarKinds, getAxleReach} from "../../lib/game/cars";
import {getTrafficShare, isDriven} from "../../lib/game/driven";
import Menu from "../menu/menuState";

// Cars and scooters on the roads (#24): a town has more of them than people on foot. They stop for good when it breaks out

/** Cars are shown when the camera is this low above the ground, metres */
const MaxViewHeight = 400;
const ViewRadius = 180;
const LookEvery = 1;
const MaxDeltaTime = 0.1;
/** Riders and their scooters are drawn in full this near the camera, metres. Farther they have a tenth of the triangles */
const RiderNearDistance = 35;
/** 估：藏起來的車要離別台這麼遠才再出現，公尺 */
const ShowAgain = 0.5;

/** So much around a place is in the picture when it is: a coach and its shadow, metres */
const SeenRoom = 20;
/** 估：metres over the land, higher than any viaduct */
const HighestRoad = 100;

/** Metres to the sides of the middle of a vehicle where a deck is looked for, the nearest first */
const BesideSlit = [1.5, -1.5, 3, -3, 4.5, -4.5];

/** A car as it stands on the road */
export interface CarView {
	car: Vehicle;
	x: number;
	y: number;
	z: number;
	heading: number;
	/** The slope it stands on, radians: nose up, left side up */
	pitch: number;
	roll: number;
	/** Map units in a meter */
	scale: number;
	/** The body on its springs, over the wheels: nose down, leaning right (#529) */
	dive: number;
	sway: number;
	/** Nobody sits in it: no lights */
	isParked: boolean;
	/** One of many side by side: it may look simpler than one on the road (#1324) */
	isInLot?: boolean;
}

/** A motorcycle as it stands on the road (#1335). `three/motorcycles.ts` draws it, and with it the ones somebody has been on */
export interface MotorcycleView {
	vehicle: Vehicle;
	x: number;
	y: number;
	z: number;
	heading: number;
	/** The slope it stands on, radians: nose down, as three.js turns about x */
	pitch: number;
	/** Map units in a meter */
	scale: number;
	/** Nobody is on it: it leans on its stand */
	isParked: boolean;
}

export default class StreetSystem extends System {
	private objects: Map<string, GenericInstancedObject> = null;
	private roads: RoadLine[] = [];
	private readonly lanes: Map<string, Lane> = new Map();
	private near: Lane[] = [];
	/** On the roads whose lanes are known (#1324), motorways and their ramps too (#1439): all but what is not paved */
	private laneTraffic: LaneTraffic = null;
	/** On motorways where no lanes are known: outside of Taiwan (#1438) */
	private readonly highways: HighwayTraffic = new HighwayTraffic();
	/** In the bays of the parking lots of each tile, and the ones around (#1324) */
	private readonly lots: Map<string, Lane[]> = new Map();
	private parked: {lane: Lane; view: CarView}[] = [];
	/** Which places are in the mountains */
	private readonly mountains: Map<string, boolean> = new Map();
	private wait: number = 0;
	/** Map units in a meter, here */
	private scale: number = 1;
	/** Nobody rides before the people are here: a scooter does not go by itself */
	private ridersReady: boolean = false;
	/** How many vehicles a road gets is in the config on R2: no traffic before that has come or been given up on (#526) */
	private isTuned: boolean = false;
	/** The cars around the player in this frame. `three/cars.ts` draws them */
	public cars: CarView[] = [];
	/** And the motorcycles, without the ones of RideSystem */
	public motorcycles: MotorcycleView[] = [];
	/** The scooters of the traffic with somebody on them: `three/scooterLamps.ts` lights their lamps. Map units, the road under them */
	public ridden: (Placed & {y: number; scale: number})[] = [];
	/** Who rides those, once asked for. Null until they are made */
	public motorcyclists: MotorcyclistModels = null;
	private isMotorcyclistsAsked: boolean = false;
	/** How many of the vehicles of motorways there are, 0 to 1: goes with the picture quality */
	public highwayShare: number = 1;
	/** Of the packed roads of a tile: is a motorway among them */
	private readonly withHighways: WeakMap<Float32Array, boolean> = new WeakMap();
	/** Somebody sits in them (`isDriven`). Without that they stand where they were left (#499) */
	public isTraffic: boolean = true;
	/** The player's, at the door */
	private ownVehicle: Vehicle = null;
	private ownOf: KeptRide = null;
	/** The vehicles of the last frame: no other one is drawn into them */
	private shown: Shown[] = [];
	private shownUp: Shown[] = [];

	public postInit(): void {
		ModelLibrary.tuned.then(() => this.isTuned = true);
	}

	/** The roads around, for who is put down on one. Not all of their vehicles: see `nearTraffic` */
	public get nearLanes(): readonly Lane[] {
		return this.near;
	}

	/** The traffic around: RideSystem takes vehicles out of it (#309) */
	public get nearTraffic(): readonly Lane[] {
		return this.near.length === 0 ? [] : [...this.near, ...this.laneTraffic?.near ?? [], ...this.highways.near, ...this.parked.map(({lane}) => lane)];
	}

	/** Is this the carriageway, of the roads around the camera */
	public isOnRoad(x: number, z: number): boolean {
		return isOnRoad(this.roads, x, z);
	}

	/** Where a thing of `radius` metres meant for (x, z) stands clear of the roads around, or null */
	public keepOffRoads(x: number, z: number, radius: number, scale: number): [number, number] | null {
		// metres from the point itself: world coordinates are too big to divide and multiply back
		const roads = this.roads.filter(({isBridge}) => !isBridge).map(({points, half}) => ({
			points: points.map(([px, pz]): [number, number] => [(px - x) / scale, (pz - z) / scale]),
			halfWidth: half / scale
		}));
		const to = getMapmoor().createRoadSpace({roads}).place(0, 0, radius);

		return to && [x + to[0] * scale, z + to[1] * scale];
	}

	/** How high a vehicle of this road stands here: the ground, or the deck of its bridge (#686). Null where that is not there yet */
	public getRoadHeight(lane: Lane, {x, z, heading}: Placed): number | null {
		if (!lane.road.isBridge) {
			return this.systemManager.getSystem(TerrainSystem).terrainHeightProvider.getHeightGlobalInterpolated(x, z, true);
		}

		const {collision} = this.systemManager.getSystem(ControlsSystem);
		let height = collision?.getRoadDeck(x, z, heading) ?? null;

		// between the deck of a ramp and that of the road it joins there may be a slit: then as high as they are
		for (let i = 0; height === null && collision && i < BesideSlit.length && isFlowing(lane as Track); i++) {
			const aside = BesideSlit[i] * this.scale;

			height = collision.getRoadDeck(x - Math.cos(heading) * aside, z + Math.sin(heading) * aside, heading);
		}

		return height;
	}

	/** Does the camera look at this place, or at what is up on a bridge there */
	private isInPicture(x: number, z: number, scale: number): boolean {
		const {camera} = this.systemManager.getSystem(SceneSystem).objects;
		const land = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider.getHeightGlobalInterpolated(x, z, true) ?? 0;
		const room = SeenRoom * scale;

		return camera.isFrustumIntersectsBoundingBox(new AABB3D(
			new Vec3(x - room, land - room, z - room), new Vec3(x + room, land + HighestRoad * scale, z + room)
		));
	}

	private addObject(name: string, model: ModelSourceBuffers): GenericInstancedObject {
		const object = new GenericInstancedObject(model);

		this.objects.set(name, object);
		this.systemManager.getSystem(SceneSystem).addInstancedObject(`street_${name}`, object);

		return object;
	}

	private load(): void {
		this.objects = new Map();
		const add = (name: string, model: ModelSourceBuffers): GenericInstancedObject => this.addObject(name, model);

		const bag = add('bag', ModelManager.getEmptyModel('shoppingBag'));
		ModelManager.loadExactColors('shoppingBag').then(model => bag.setModel(model)).catch(e => console.error(e));
		const levels = Array.from({length: ScooterKinds}, (_, i) => (
			['parked', 'ridden', 'far'].map(level => add(`${level}${i}`, ModelManager.getEmptyModel('scooter')))
		));
		ModelManager.loadScooters()
			.then(models => levels.forEach(([parked, ridden, far], i) => {
				parked.setModel(models[i].parked);
				ridden.setModel(models[i].ridden);
				far.setModel(models[i].far);
			}))
			.catch(e => console.error(e));

		loadRiders()
			.then(({near, far, picture}) => {
				near.forEach((model, i) => add(`rider${i}`, model).picture = picture);
				far.forEach((model, i) => add(`riderFar${i}`, model).picture = picture);
				this.ridersReady = true;
			})
			.catch(e => console.warn('No riders: the model library is not available', e));
	}

	/** Who rides the motorcycles is made when the first one is near. True once they are there */
	public askMotorcyclists(): boolean {
		if (!this.isMotorcyclistsAsked) {
			this.isMotorcyclistsAsked = true;
			loadMotorcyclists()
				.then(models => {
					models.near.forEach((model, i) => this.addObject(`riderMoto${i}`, model).picture = models.picture);
					models.far.forEach((model, i) => this.addObject(`riderMotoFar${i}`, model).picture = models.picture);
					this.motorcyclists = models;
				})
				.catch(e => console.warn('Nobody for the motorcycles: the model library is not available', e));
		}

		return this.motorcyclists !== null;
	}

	/** Only tiles the camera sees are fetched: one that is not even asked for stays away as long as nobody turns round (#1460) */
	private getBeyond(x: number, z: number): Beyond {
		const size = MathUtils.getTileSizeInMeters(16);

		for (const {position, roads, lanes} of this.systemManager.getSystem(TileSystem).tiles.values()) {
			if (x >= position.x && z >= position.z && x < position.x + size && z < position.z + size) {
				return roads && !lanes ? 'nothing' : 'coming';
			}
		}

		return 'unseen';
	}

	private hasHighway(roads: Float32Array): boolean {
		if (!this.withHighways.has(roads)) {
			this.withHighways.set(roads, unpackRoads(roads).some(({highway, hasLanes}) => highway && hasLanes));
		}

		return this.withHighways.get(roads);
	}

	/** The roads of the loaded tiles that come near the point, and their traffic */
	private look(x: number, z: number, scale: number, isStopped: boolean): void {
		const heights = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider;
		const size = MathUtils.getTileSizeInMeters(16);
		const reach = ViewRadius * scale;
		const near: Lane[] = [];
		const seen: Set<string> = new Set();
		const withLanes: LaneTile[] = [];
		const highways: HighwayTile[] = [];
		const getHeight = (px: number, pz: number): number | null => heights.getHeightGlobalInterpolated(px, pz, true);
		this.roads = [];

		const parked: Lane[] = [];

		for (const tile of this.systemManager.getSystem(TileSystem).tiles.values()) {
			const {x: tileX, z: tileZ} = tile.position;

			const wide = reach + HighwayMargin * scale;

			if (tile.roads && x > tileX - wide && z > tileZ - wide && x < tileX + size + wide && z < tileZ + size + wide) {
				if (!tile.lanes) {
					highways.push({getRoads: () => unpackRoads(tile.roads, tileX, tileZ), x: tileX, z: tileZ, size});
				} else if (this.hasHighway(tile.roads)) {
					// from there they come into sight
					withLanes.push({lanes: tile.lanes, x: tileX, z: tileZ});
				}
			}

			if (!tile.roads || x < tileX - reach || z < tileZ - reach || x > tileX + size + reach || z > tileZ + size + reach) {
				continue;
			}

			if (tile.parking && this.isTuned) {
				const key = `${tileX} ${tileZ}`;

				// kept: what somebody took from there is gone
				if (!this.lots.has(key)) {
					this.lots.set(key, createParked(tile.parking, tileX, tileZ, scale));
				}

				parked.push(...this.lots.get(key));
			}

			if (tile.lanes && !this.hasHighway(tile.roads)) {
				withLanes.push({lanes: tile.lanes, x: tileX, z: tileZ});
			}

			for (const road of unpackRoads(tile.roads, tileX, tileZ)) {
				const isNear = road.points.some(([px, pz], i) => {
					const [qx, qz] = road.points[i - 1] ?? [px, pz];

					// a long straight piece has no point near its middle
					return Math.hypot((px + qx) / 2 - x, (pz + qz) / 2 - z) < reach + Math.hypot(px - qx, pz - qz) / 2;
				});

				if (!isNear) {
					continue;
				}

				const key = `${road.points[0].join()} ${road.points[road.points.length - 1].join()}`;

				if (seen.has(key)) {
					continue;
				}

				seen.add(key);
				this.roads.push(road);
				let lane = this.lanes.get(key);

				if (!lane) {
					if (!this.isTuned) {
						continue;
					}

					const isMountain = isMountainRoad(road, scale, getHeight);

					// the ground is not here yet: next time
					if (isMountain === null) {
						continue;
					}

					lane = road.highway || road.hasLanes && tile.lanes ? {road, length: 0, vehicles: []} : createLane(road, scale, isMountain);
					this.lanes.set(key, lane);
				}

				near.push(lane);
			}
		}

		this.near = near;
		// they stand still: looking how high the ground is now and then will do
		this.parked = pickParked(parked, x, z, reach, isPhone() ? MostParkedOnPhone : MostParked).flatMap(lane => {
			const view = this.getCarView(lane.vehicles[0], place(lane, lane.vehicles[0], scale, true), scale, true);

			return view ? [{lane, view: {...view, isInLot: true}}] : [];
		});

		if (this.isTuned) {
			this.highways.look(
				highways, x, z, reach, scale, isStopped, (lane, at) => this.getRoadHeight(lane, at) !== null, (px, pz) => this.isInPicture(px, pz, scale)
			);
			this.laneTraffic ??= new LaneTraffic(getMapmoor());
			this.laneTraffic.look(withLanes, x, z, reach, scale, isStopped, (px, pz) => {
				const key = `${px} ${pz}`;

				if (!this.mountains.has(key)) {
					const isMountain = isMountainRoad({points: [[px, pz]], half: 0, oneway: true, rank: 0}, scale, getHeight);

					if (isMountain === null) {
						return null;
					}

					this.mountains.set(key, isMountain);
				}

				return this.mountains.get(key);
			}, {
				getBeyond: (px, pz) => this.getBeyond(px, pz), isSeen: (px, pz) => this.isInPicture(px, pz, scale),
				isThere: (lane, at) => this.getRoadHeight(lane, at) !== null, highwayShare: this.highwayShare
			});
		}
	}

	public update(deltaTime: number): void {
		const camera = this.systemManager.getSystem(SceneSystem).objects.camera;
		const heights = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider;
		const {x, y, z} = this.systemManager.getSystem(ControlsSystem).personPosition;
		const ground = heights.getHeightGlobalInterpolated(x, z, true);
		const visible = ground !== null && camera.position.y - ground < MaxViewHeight;
		const scale = MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(x, z).lat);
		const step = Math.min(MaxDeltaTime, deltaTime || 0);

		this.scale = scale;

		const people = this.systemManager.getSystem(PeopleSystem);

		this.isTraffic = isDriven(Menu.mode, people.storyTime);
		const broken = !this.isTraffic;

		setTrafficShare(getTrafficShare(Menu.mode, isPhone()));

		this.wait -= step;

		if (this.wait <= 0) {
			this.wait = LookEvery;

			if (visible) {
				this.look(x, z, scale, broken);
			} else {
				this.near = [];
			}
		}

		if (!this.objects) {
			if (this.near.length === 0 && !people.parked && this.systemManager.getSystem(RideSystem).owned.length === 0) {
				return;
			}

			this.load();
		}

		const {collision} = this.systemManager.getSystem(ControlsSystem);
		// what the traffic stops for: who is on the same bridge, or below it as well
		const deck = collision?.getDeckHeight(x, z, y) ?? null;
		const onFoot = y - (deck ?? ground) < 3 ? {x, z} : null;
		const [originX, originZ] = [Math.round(x), Math.round(z)];
		const lists: Map<string, number[]> = new Map(Array.from(this.objects.keys(), name => [name, []]));
		const put = (name: string, px: number, pz: number, heading: number, lift: number = 0): void => {
			const height = heights.getHeightGlobalInterpolated(px, pz, true);

			if (height !== null && Math.hypot(px - x, pz - z) < ViewRadius * scale) {
				lists.get(name).push(px - originX, height + lift, pz - originZ, scale, heading);
			}
		};

		this.cars = [];
		this.motorcycles = [];
		this.ridden = [];

		const [before, beforeUp] = [this.shown, this.shownUp];
		// on bridges, and on the ground: neither is in the way of the other
		const up: Shown[] = [];
		const ride = this.systemManager.getSystem(RideSystem);
		// the ones somebody has been in and the player's own stand where they are: the traffic makes room
		this.shown = ride.owned.map(({vehicle, pose}) => ({vehicle, ...getFootprint(vehicle, pose)}));

		if (people.parked) {
			const {kind} = people.parked;

			if (kind !== 'scooter' && this.ownOf !== people.parked) {
				this.ownOf = people.parked;
				this.ownVehicle = createKept(people.parked);
			}

			if (kind === 'car') {
				this.shown.push({vehicle: this.ownVehicle, ...getFootprint(this.ownVehicle, people.parked)});
			}
		}

		this.shown.filter(({x: px, z: pz, vehicle}) => {
			const owned = ride.owned.find(one => one.vehicle === vehicle);

			return owned && this.getDeckLift(owned.pose, px, pz) > scale;
		}).forEach(one => up.push(...this.shown.splice(this.shown.indexOf(one), 1)));
		this.shownUp = up;

		/** False where it would stand in one that is already there, or its bridge is not */
		const takeRoom = (lane: Lane, vehicle: Vehicle, at: Placed): boolean => {
			const {isBridge} = lane.road;
			const own = getFootprint(vehicle, at);
			const margin = vehicle.hidden ? ShowAgain : 0;
			const shown = isBridge ? up : this.shown;

			if (isBridge && this.getRoadHeight(lane, at) === null) {
				vehicle.hidden = true;

				return false;
			}

			vehicle.hidden = shown.some(other => isOverlapping(own, other, scale, margin) && (broken || isSameWay(own, other)));

			if (!vehicle.hidden) {
				shown.push({vehicle, ...own});
			}

			return !vehicle.hidden;
		};

		if (visible && !broken) {
			const isOnFoot = !this.systemManager.getSystem(ControlsSystem).ride;
			const getLevel = (isBridge: boolean): Level => ({
				person: isBridge === (deck !== null) ? onFoot : null, others: isBridge ? beforeUp : before
			});

			this.laneTraffic?.drive(step, scale, isOnFoot, getLevel);
			this.highways.drive(step, scale, isOnFoot, getLevel);
		}

		// no road and nobody else gets into their bays, only what somebody has driven there
		const moved = [...this.shown];

		for (const {lane: {vehicles: [vehicle]}, view} of visible && this.near.length > 0 ? this.parked : []) {
			if (vehicle) {
				vehicle.hidden = moved.some(other => isOverlapping(getFootprint(vehicle, view), other, scale, vehicle.hidden ? ShowAgain : 0));

				if (!vehicle.hidden) {
					this.cars.push(view);
				}
			}
		}

		for (const lane of visible ? [...this.near, ...this.near.length > 0 ? [...this.laneTraffic?.near ?? [], ...this.highways.near] : []] : []) {
			if (!broken && lane.length > 0 && lane.road.kerb === undefined && !lane.road.highway) {
				const isUp = !!lane.road.isBridge;

				drive(lane, step, scale, isUp === (deck !== null) ? onFoot : null, !this.systemManager.getSystem(ControlsSystem).ride, isUp ? beforeUp : before,
					(px, pz) => this.isInPicture(px, pz, scale));
			}

			for (const vehicle of lane.vehicles) {
				if (broken && !vehicle.left) {
					continue;
				}

				if (vehicle.type === 'car') {
					const at = placeCar(lane, vehicle, scale, broken);

					if (Math.hypot(at.x - x, at.z - z) < ViewRadius * scale && takeRoom(lane, vehicle, at)) {
						this.addCar(vehicle, at, scale, false, 0, 0, null, lane);
					}

					continue;
				}

				const at = place(lane, vehicle, scale, broken);

				if (!takeRoom(lane, vehicle, at)) {
					continue;
				}

				const lift = lane.road.isBridge ? this.getRoadHeight(lane, at) - (heights.getHeightGlobalInterpolated(at.x, at.z, true) ?? 0) : 0;

				const isNear = Math.hypot(at.x - camera.position.x, ground - camera.position.y, at.z - camera.position.z) <
					RiderNearDistance * scale;

				if (vehicle.type === 'moto') {
					// it does not go by itself
					if (broken || this.askMotorcyclists()) {
						this.addMotorcycle(vehicle, at, scale, broken, lift);
					}

					if (!broken && this.motorcyclists) {
						put(`${isNear ? 'riderMoto' : 'riderMotoFar'}${vehicle.rider % MotorcyclistCount}`, at.x, at.z, at.heading, lift);
					}
				} else if (broken) {
					put(`${isNear ? 'parked' : 'far'}${vehicle.kind}`, at.x, at.z, at.heading, lift);
				} else if (this.ridersReady) {
					put(`${isNear ? 'ridden' : 'far'}${vehicle.kind}`, at.x, at.z, at.heading, lift);
					put(`${isNear ? 'rider' : 'riderFar'}${vehicle.rider % Riders.length}`, at.x, at.z, at.heading, lift);
					this.ridden.push({...at, scale, y: (heights.getHeightGlobalInterpolated(at.x, at.z, true) ?? 0) + lift});
				}
			}
		}

		// the ones somebody has been in (#309)
		for (const owned of visible ? ride.owned : []) {
			const {pose, vehicle} = owned;

			if (Math.hypot(pose.x - x, pose.z - z) > ViewRadius * scale) {
				continue;
			}

			if (vehicle.type === 'car') {
				// from the driver's seat the body is left out: the models are not made to be seen from inside
				if (ride.driven !== owned || this.systemManager.getSystem(ControlsSystem).isThirdPerson) {
					this.addCar(vehicle, pose, scale, ride.driven !== owned, pose.pitch, pose.roll, pose);
				}
			} else if (vehicle.type === 'scooter') {
				this.putOwnScooter(put, owned, ride.driven === owned);
			}
		}

		// the player's own, at the door (#292)
		if (visible && people.parked) {
			const {kind, color, x: px, z: pz, heading} = people.parked;

			if (kind === 'car') {
				this.addCar(this.ownVehicle, {x: px, z: pz, heading}, scale, true, 0, 0, people.parked);
			} else if (kind === 'moto') {
				this.addMotorcycle(this.ownVehicle, {x: px, z: pz, heading}, scale, true, this.getDeckLift(people.parked, px, pz));
			} else {
				put(`parked${color % ScooterKinds}`, px, pz, heading, this.getDeckLift(people.parked, px, pz));
			}
		}

		for (const {x: px, z: pz, heading, y: lift} of visible ? people.bags : []) {
			put('bag', px, pz, heading, lift);
		}

		for (const [name, object] of this.objects) {
			const list = lists.get(name);

			if (list.length === 0 && object.instanceCount === 0) {
				continue;
			}

			object.position.set(originX, 0, originZ);
			object.updateMatrix();
			object.updateMatrixWorld();
			object.placeInstances(list);
		}
	}

	/** Set by the engine once it draws the scooters somebody has ridden: those lean (#529) */
	public tilts: boolean = false;

	/** One of the models that were loaded for the street, or null until then */
	public getModel(name: string): GenericInstancedObject | null {
		const object = this.objects?.get(name);

		return object && object.model.indices.length > 3 ? object : null;
	}

	/** Ridden by the player it has its stand up, and seen from behind somebody sits on it */
	private putOwnScooter(
		put: (name: string, x: number, z: number, heading: number, lift?: number) => void, {pose, vehicle}: Owned, isRidden: boolean
	): void {
		// leaning into a bend or lying on its side: three/tiltedScooters.ts draws it
		if (this.tilts) {
			return;
		}

		const lift = this.getDeckLift(pose, pose.x, pose.z);

		put(`${isRidden ? 'ridden' : 'parked'}${vehicle.kind}`, pose.x, pose.z, pose.heading, lift);

		if (isRidden && this.ridersReady && this.systemManager.getSystem(ControlsSystem).isThirdPerson) {
			put('rider0', pose.x, pose.z, pose.heading, lift);
		}
	}

	private addMotorcycle(vehicle: Vehicle, {x, z, heading}: Placed, scale: number, isParked: boolean, lift: number): void {
		const heights = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider;
		// flat on a bridge: the ground far below says nothing
		const stance = getStance(
			(px, pz) => heights.getHeightGlobalInterpolated(...lift > 0 ? [x, z] as const : [px, pz] as const, true), {x, z, heading}, vehicle.length, scale
		);

		if (stance) {
			this.motorcycles.push({vehicle, x, z, heading, scale, isParked, pitch: stance.pitch, y: stance.y + lift});
		}
	}

	/** On its four wheels */
	/** How far above the ground what somebody has been in stands: on a bridge it came up to (#686) */
	private getDeckLift(one: object, x: number, z: number): number {
		const {collision} = this.systemManager.getSystem(ControlsSystem);
		const ground = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider.getHeightGlobalInterpolated(x, z, true);

		return ground === null || !collision ? 0 : collision.followDeck(one, x, z, ground) - ground;
	}

	/** @param onDeck what a vehicle is followed by onto bridges: those of the player. The traffic goes by its `lane` */
	private addCar(...car: Parameters<StreetSystem['getCarView']>): void {
		const view = this.getCarView(...car);

		if (view) {
			this.cars.push(view);
		}
	}

	/** Null where the ground is not there yet */
	private getCarView(
		car: Vehicle, {x, z, heading}: Placed, scale: number, isParked: boolean = false, dive: number = 0, sway: number = 0, onDeck: object = null,
		lane: Lane = null
	): CarView | null {
		const heights = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider;
		const {width} = CarKinds[car.kind];
		const [front, rear] = getAxleReach(CarKinds[car.kind]);
		const [sin, cos] = [Math.sin(heading) * scale, Math.cos(heading) * scale];
		const {collision} = this.systemManager.getSystem(ControlsSystem);
		const middle = onDeck && heights.getHeightGlobalInterpolated(x, z, true);
		const under = lane?.road.isBridge ? this.getRoadHeight(lane, {x, z, heading}) :
			middle === null || !onDeck || !collision ? null : collision.followDeck(onDeck, x, z, middle);
		const isOnViaduct = !!lane?.road.isBridge && isFlowing(lane as Track);
		const at = (ahead: number, left: number): number => {
			const [px, pz] = [x + sin * ahead + cos * left, z + cos * ahead - sin * left];
			const ground = heights.getHeightGlobalInterpolated(px, pz, true);

			if (under === null) {
				return ground;
			}

			const height = collision.getWheelHeight(px, pz, under, ground);

			return isOnViaduct ? keepLevel(height, under, ahead * scale, left * scale) : height;
		};
		const [a, b, left, right] = [at(front, 0), at(rear, 0), at(0, width / 2), at(0, -width / 2)];

		if (a === null || b === null || left === null || right === null) {
			return null;
		}

		const slope = (a - b) / (front - rear);

		return {
			car, x, z, heading, scale, isParked, dive, sway,
			y: b - slope * rear,
			pitch: Math.atan(slope / scale),
			roll: Math.atan((left - right) / (width * scale))
		};
	}
}
