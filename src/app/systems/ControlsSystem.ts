import Vec3 from "~/lib/math/Vec3";
import MathUtils from "~/lib/math/MathUtils";
import {Viewpoint} from "~/lib/game/streetView";
import URLControlsStateHandler from "../controls/URLControlsStateHandler";
import Vec2 from "~/lib/math/Vec2";
import {readGame, SaveKey, Spot} from "../../lib/game/save";
import {asHome, Place} from "../../lib/game/home";
import Config from "../Config";
import Menu, {getWaitingPlace} from "../menu/menuState";
import {beginsInOwnEyes} from "../../lib/game/mode";
import {canFly} from "../firstVersion";
import {getGameStorage} from "../debug";
import findLanding from "../../lib/game/landing";
import System from "../System";
import type {DriveInput} from "../vehicles/drive";
import SceneSystem from './SceneSystem';
import Easing from "~/lib/math/Easing";
import GroundControlsNavigator from "../controls/GroundControlsNavigator";
import createSnorkel, {Snorkel} from "../controls/snorkel";
import type SeaFloor from "../controls/seaFloor";
import getActionDock from "../world/story/ActionDock";
import ControlsNavigator from "../controls/ControlsNavigator";
import FreeControlsNavigator, {Ride, Thrown, WalkState} from "../controls/FreeControlsNavigator";
import type {Mover} from "~/app/controls/FreeControlsNavigator";
import CursorStyleSystem from "./CursorStyleSystem";
import PerspectiveCamera from "~/lib/core/PerspectiveCamera";
import TerrainSystem from "~/app/systems/TerrainSystem";
import SlippyControlsNavigator from "~/app/controls/SlippyControlsNavigator";

const WheelZoomFactor = 6;
const MaxFlightStartDistance = 1500;
const MinMapStartDistance = 200;
const MinMapStartPitch = MathUtils.toRad(35);
// A press that moves no further than this, in pixels, is a click and not a drag of the map
const ClickSlop = 5;
// A link that looks from no farther than this, in meters, is opened on foot at the point it looks at
const MaxStreetLinkDistance = 100;
import GardenWalls from "~/app/controls/gardenWalls";
import {Sites} from "~/app/world/landmarks/site";
import WalkCollision from "~/app/controls/WalkCollision";
import TileSystem from "~/app/systems/TileSystem";
import createLedges from "~/app/controls/ledges";
import WalkSounds from "~/app/controls/WalkSounds";
import {VoiceCall} from "~/lib/game/deadVoices";
import {Strain} from "~/lib/game/breathing";
import type {SoundGraph} from "../controls/DriveSounds";
import {pressed} from '~/app/playStats';

export interface ControlsState {
	x: number;
	z: number;
	pitch: number;
	yaw: number;
	distance: number;
}

export enum NavigationMode {
	Ground,
	Free,
	Slippy
}

/** Null for a new game, or where the browser keeps none */
function savedPlaces(): {home: Place; at?: Spot} | null {
	try {
		const game = readGame(getGameStorage().getItem(SaveKey));

		return game && {home: asHome(game.home, Config.StartPosition), at: game.at};
	} catch (e) {
		return null;
	}
}

/** Seconds somebody who typed coordinates waits for the ground before being told it does not come (#631) */
const GoTimeout = 60;

export default class ControlsSystem extends System {
	private readonly element: HTMLElement;
	public mode: NavigationMode = NavigationMode.Ground;
	private camera: PerspectiveCamera;
	private tick: number = 0;
	public target: Vec3 = new Vec3();
	private state: ControlsState;
	private urlHandler: URLControlsStateHandler = new URLControlsStateHandler();
	private wheelZoomScale: number = 0;
	private wheelZoomScaleTarget: number = 0;
	private preferFlight: boolean = true;
	/** The home page is up: nobody has woken yet */
	private awaiting: boolean = false;
	/** The walk began at a link: the address stays, so that a reload comes back there */
	private walkingFromLink: boolean = false;
	private readonly pressPoint: {x: number; y: number} = {x: 0, y: 0};
	/** A click on the map, walked to in the next update so that the flight controls do not see the same click */
	private clickedPoint: {x: number; y: number} = null;

	private groundNavigator: GroundControlsNavigator;
	/** Only with the island (#1032): null in every other game */
	private snorkel: Snorkel = null;
	private freeNavigator: FreeControlsNavigator;

	/** For photo mode (#1405) */
	public get navigator(): FreeControlsNavigator {
		return this.freeNavigator;
	}

	/** How far the camera is behind the person on foot, 0 through their own eyes */
	public get cameraDistance(): number {
		return this.freeNavigator?.cameraDistance ?? 0;
	}
	private slippyNavigator: SlippyControlsNavigator;
	private activeNavigator: ControlsNavigator = null;
	private walkSounds: WalkSounds;

	/** What the walking person bumps into, and the doors. Null until the first update */
	public collision: WalkCollision = null;

	public constructor() {
		super();

		this.element = <HTMLCanvasElement>document.getElementById('canvas');

		this.element.addEventListener('contextmenu', (e: MouseEvent) => e.preventDefault());
		this.element.addEventListener('mousedown', (e: MouseEvent) => this.mouseDownEvent(e));
		this.element.addEventListener('mouseup', (e: MouseEvent) => this.mouseUpEvent(e));
		this.element.addEventListener('click', (e: MouseEvent) => this.clickEvent(e));
		window.addEventListener('keydown', (e: KeyboardEvent) => this.keyDownEvent(e));
	}

	/** Everything the game sounds goes through this one; null before the first tap */
	public get soundContext(): AudioContext | null {
		return this.walkSounds?.graph?.context ?? null;
	}

	public postInit(): void {

	}

	public lookAtNorth(): void {
		if (this.activeNavigator) {
			this.activeNavigator.lookAtNorth();
		}
	}

	private initCameraAndNavigators(): void {
		this.camera = this.systemManager.getSystem(SceneSystem).objects.camera;

		const cursorStyleSystem = this.systemManager.getSystem(CursorStyleSystem);
		const terrainHeightProvider = this.systemManager.getSystem(TerrainSystem).terrainHeightProvider;

		this.groundNavigator = new GroundControlsNavigator(this.element, this.camera, cursorStyleSystem, terrainHeightProvider);
		const tileSystem = this.systemManager.getSystem(TileSystem);
		const tileSize = MathUtils.getTileSizeInMeters(16);
		this.collision = new WalkCollision(() => tileSystem.tiles.values(), tileSize, true, true);
		this.collision.decks.push(createLedges(() => tileSystem.tiles.values(), tileSize));
		this.collision.sites = Sites;
		this.freeNavigator = new FreeControlsNavigator(this.element, this.camera, terrainHeightProvider, this.collision,
			new GardenWalls(() => tileSystem.tiles.values(), tileSize));
		this.snorkel = createSnorkel(this.collision, (x, z) => terrainHeightProvider.getHeightGlobalInterpolated(x, z, true));
		this.freeNavigator.swimmer = this.snorkel;
		this.walkSounds = new WalkSounds(() => this.personPosition, this.collision, terrainHeightProvider);
		this.slippyNavigator = new SlippyControlsNavigator(this.element, this.camera, cursorStyleSystem, terrainHeightProvider);

		this.activeNavigator = this.slippyNavigator;
		this.slippyNavigator.enable();
		this.slippyNavigator.syncWithCamera(null);
		this.mode = NavigationMode.Slippy;

		this.initStateFromHash();
	}

	private initStateFromHash(): void {
		const [newState] = this.urlHandler.getStateFromHash();

		if (newState) {
			// only here: an address changed in the middle of a game leaves the view as the player has it
			this.freeNavigator.beginView(!beginsInOwnEyes(Menu.mode, true));
			this.openLink(newState);
		} else {
			const {lat, lon, pitch, yaw, distance} = Config.StartPosition;
			// behind the home page the street the main button leads to is fetched and built already, not some other town (#874)
			const waiting = getWaitingPlace(Menu.open, Menu.mode);
			const place = waiting ?? {lat, lon};
			const start = MathUtils.degrees2meters(place.lat, place.lon);
			// a game kept from before goes on where it was left (#612), or wakes up at its own home (#259)
			const saved = savedPlaces();
			const home = !waiting && saved && (saved.at ?? saved.home);
			const startPosition = home ? new Vec2(home.x, home.z) : start;

			this.state = {
				x: startPosition.x,
				z: startPosition.y,
				pitch: MathUtils.toRad(pitch),
				yaw: MathUtils.toRad(yaw),
				distance: distance
			}

			this.updatePositionFromState(this.state);

			// the game of the dead asked for before a reload (#802) begins at its own place, chosen like on the home page
			if (waiting) {
				this.awaiting = true;
			} else {
				this.goOnFrom(saved, startPosition.x, startPosition.y);
			}
		}
	}

	/** Somebody was chosen on the home page: a new one starts in the street of their town, an old one at their home */
	private startFromMenu(): void {
		const start = Menu.takeStart();

		if (!start) {
			return;
		}

		this.awaiting = false;
		const {lat, lon, yaw = 0}: {lat: number; lon: number; yaw?: number} = start.place ?? Config.StartPosition;
		const town = MathUtils.degrees2meters(lat, lon);
		const saved = !start.who && savedPlaces();

		// somebody new starts in the open in the street, not in whatever house is nearest (#537)
		if (start.who) {
			this.preferFlight = true;
			this.activateNavigator(NavigationMode.Free);
			this.freeNavigator.beginView(!beginsInOwnEyes(Menu.mode, false));
			// waits as long for the map as a link does
			this.freeNavigator.walkToLink(town.x, town.y, MathUtils.toRad(yaw));
			return;
		}

		this.goOnFrom(saved, town.x, town.y);
	}

	/** Where the kept game was left; its home when that place is no good, and (x, z) without a kept game */
	private goOnFrom(saved: {home: Place; at?: Spot} | null, x: number, z: number): void {
		const home = saved ? saved.home : {x, z};
		const at = saved?.at;

		// under a roof: waking there opens the house and stands in it
		if (!at || at.in) {
			this.wake((at ?? home).x, (at ?? home).z);
			return;
		}

		const {lat, lon} = MathUtils.meters2degrees(at.x, at.z);
		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		// the water is asked of the map; where that does not answer the place is taken as it is
		const water = findLanding(lat, lon).then(
			landing => typeof landing === 'string' ? null : landing.isWater,
			(): null => null
		);
		this.freeNavigator.resumeAt(at.x, at.z, at.yaw, water).then(isStanding => {
			if (!isStanding) {
				this.wake(home.x, home.z);
			}
		});
	}

	/** Close to the ground means walking there; from higher up it is a view to fly over. ?fly keeps every link a view */
	private openLink(state: ControlsState): void {
		this.state = state;

		// without flying, a link from high up stands one at the place it looks at
		if (canFly && (state.distance > MaxStreetLinkDistance || new URLSearchParams(window.location.search).has('fly'))) {
			this.updatePositionFromState(state);
			return;
		}

		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		this.freeNavigator.walkToLink(state.x, state.z, state.yaw);
		this.walkingFromLink = true;
	}

	/** Without an address to go to, the game starts inside a house */
	private wake(x: number, z: number): void {
		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		this.freeNavigator.wakeAt(x, z);
	}

	public getLatLon(): {lat: number; lon: number} {
		return MathUtils.meters2degrees(this.camera.position.x, this.camera.position.z);
	}

	/** Where the eyes are and how they look (#577). On foot the person, not the camera behind them */
	public getStreetViewpoint(): Viewpoint {
		const isWalking = this.walkState === 'walking';
		const {x, z} = isWalking ? this.personPosition : this.camera.position;
		const half = Math.tan(MathUtils.toRad(this.camera.effectiveFov) / 2) * this.camera.aspect;

		return {
			...MathUtils.meters2degrees(x, z),
			heading: MathUtils.toDeg(this.northDirection),
			pitch: this.isFlying ? -MathUtils.toDeg(this.walkPitch) : -MathUtils.toDeg(this.groundNavigator.getCurrentState().pitch),
			fov: MathUtils.toDeg(2 * Math.atan(half))
		};
	}

	public setState(lat: number, lon: number, pitch: number, yaw: number, distance: number): void {
		if (!canFly) {
			this.walkToLatLon(lat, lon);
			return;
		}

		const position = MathUtils.degrees2meters(lat, lon);

		this.state.x = position.x;
		this.state.z = position.y;
		this.state.pitch = MathUtils.toRad(pitch);
		this.state.yaw = MathUtils.toRad(yaw);
		this.state.distance = distance;

		this.updatePositionFromState(this.state);
	}

	private updateStateFromPosition(): void {
		if (this.activeNavigator) {
			this.state = this.activeNavigator.getCurrentState();
		}
	}

	private updatePositionFromState(state: ControlsState): void {
		if (state.distance >= Config.MaxCameraDistance) {
			this.activateNavigator(NavigationMode.Slippy);
		} else {
			this.activateNavigator(this.preferFlight ? NavigationMode.Free : NavigationMode.Ground);
		}

		if (this.activeNavigator) {
			this.activeNavigator.syncWithState(state);
		}
	}

	private activateNavigator(mode: NavigationMode): void {
		const navigators = {
			[NavigationMode.Ground]: this.groundNavigator,
			[NavigationMode.Free]: this.freeNavigator,
			[NavigationMode.Slippy]: this.slippyNavigator
		};
		const navigator = navigators[mode];

		if (this.activeNavigator !== navigator) {
			this.activeNavigator?.disable();
			navigator.enable();
		}

		this.activeNavigator = navigator;
		this.mode = mode;
	}

	public get isFlying(): boolean {
		return this.mode === NavigationMode.Free;
	}

	public get flightSpeed(): number {
		return this.freeNavigator?.speed ?? Config.FlightDefaultSpeed;
	}

	public get walkState(): WalkState {
		return this.freeNavigator?.walkState ?? 'off';
	}

	/** Where the walking person is: the camera's place otherwise */
	public get personPosition(): Vec3 {
		return this.walkState === 'walking' ? this.freeNavigator.eye : this.camera.position;
	}

	/** How high the walking person's feet are, or null when not on foot */
	public get feetHeight(): number | null {
		return this.walkState === 'walking' ? this.freeNavigator.feetHeight : null;
	}

	/** A foot of the walking person came down in this frame */
	public get isFootfall(): boolean {
		return this.freeNavigator?.isFootfall ?? false;
	}

	/** What is needed to draw the person from behind, or null when looking through their eyes or not on foot */
	public get body(): {x: number; y: number; z: number; yaw: number; cameraDistance: number} | null {
		if (this.thrown) {
			const {x, y, z, turn} = this.thrown;

			// seen however near the camera has come
			return {x, y, z, yaw: Math.PI / 2 - turn, cameraDistance: Infinity};
		}

		if (this.walkState !== 'walking' || this.ride || this.freeNavigator.cameraDistance === 0) {
			return null;
		}

		const {x, z} = this.freeNavigator.eye;

		return {x, y: this.freeNavigator.feetHeight, z, yaw: this.freeNavigator.yaw, cameraDistance: this.freeNavigator.cameraDistance};
	}

	public get isFirstPerson(): boolean {
		return this.walkState === 'walking' && !this.ride && !this.thrown && !this.freeNavigator.isThirdPerson;
	}

	/** The vehicle being driven, or null */
	public get ride(): Ride | null {
		return this.freeNavigator?.ride ?? null;
	}

	/** Tumbling or lying after a crash, or null (#529) */
	public get thrown(): Thrown | null {
		return this.freeNavigator?.thrown ?? null;
	}

	/** Neither hands nor feet are free: driving, or thrown off */
	public get isBusy(): boolean {
		return Boolean(this.ride || this.thrown);
	}

	public get rush(): number {
		return this.freeNavigator?.rush ?? 0;
	}

	public throwOff(push: Thrown['push'], hit: number): void {
		this.freeNavigator.throwOff(push, hit);
	}

	public standUp(): void {
		this.freeNavigator.standUp();
	}

	/** Shut in a car, not out on two wheels */
	public get isInCar(): boolean {
		return this.ride?.spec.lean === 0;
	}

	/** Seen from behind, whether on foot or driving */
	public get isThirdPerson(): boolean {
		return this.freeNavigator?.isThirdPerson ?? true;
	}

	public getIn(ride: Ride): void {
		this.freeNavigator.getIn(ride);
	}

	public getOut(x: number, z: number): void {
		const spot = this.freeNavigator.getOutOfWater(x, z);

		this.freeNavigator.getOut(spot.x, spot.z);
	}

	/** Where the walking person looks, in radians: positive is down */
	public setHeld(isHeld: boolean): void {
		if (this.freeNavigator) {
			this.freeNavigator.isHeld = isHeld;
		}
	}

	/** Through a telescope, 1 without one */
	public magnify(times: number): void {
		if (this.freeNavigator) {
			this.freeNavigator.magnified = times;
		}
	}

	public get walkPitch(): number {
		return this.freeNavigator?.pitch ?? 0;
	}

	/** Where the walking person faces, in radians: 0 is towards +x */
	public get walkYaw(): number {
		return this.freeNavigator?.yaw ?? 0;
	}

	/** A blow was swung: the view stays where the player put it, only pushed in a little (#377) */
	public pushFightFov(): void {
		if (this.walkState === 'walking') {
			this.freeNavigator.pushFightFov();
		}
	}

	public jolt(share: number): void {
		this.freeNavigator?.jolt(share);
	}

	public playFight(names: string[]): void {
		this.walkSounds.fight(names);
	}

	/** A recorded sound, once */
	public playCue(name: string): void {
		this.walkSounds.cue(name);
	}

	public playBurst(hit: 'head' | 'body' | null): void {
		this.walkSounds.burst(hit);
	}

	public playGrab(): void {
		this.walkSounds.grabbed();
	}

	/** Turns the walking person's eyes by so many pixels of a finger */
	public dragView(dx: number, dy: number): void {
		this.freeNavigator?.dragView(dx, dy);
	}

	public takeDodge(): number {
		return this.freeNavigator?.takeDodge() ?? 0;
	}

	public dodge(side: number, metres: number, seconds: number): void {
		this.freeNavigator?.dodge(side, metres, seconds);
	}

	public takeFingerTurn(): number {
		return this.freeNavigator?.takeFingerTurn() ?? 0;
	}

	public turnView(right: number, down: number): void {
		this.freeNavigator?.turnView(right, down);
	}

	/** The gun climbs, and comes down again: radians, positive is up and to the right */
	public liftView(up: number, right: number = 0): void {
		this.freeNavigator?.liftView(up, right);
	}

	/** Along the sights or not, and how far one has got with it, 0 to 1 (#567) */
	public setAim(isAiming: boolean, share: number): void {
		if (this.freeNavigator) {
			this.freeNavigator.setAiming(isAiming);
			this.freeNavigator.aim = share;
		}
	}

	/** How fast one walks and runs, beside the usual (#728) */
	public setPace(share: number): void {
		if (this.freeNavigator) {
			this.freeNavigator.pace = share;
		}
	}

	public setMover(mover: Mover | null): void {
		if (this.freeNavigator) {
			this.freeNavigator.mover = mover;
		}
	}

	/** The bottom of the sea (#1208), null where nobody snorkels */
	public get seaFloor(): SeaFloor | null {
		return this.snorkel?.bottom ?? null;
	}

	public get isSwimming(): boolean {
		return this.snorkel?.isIn ?? false;
	}

	/** In water too deep to stand in */
	public get isAfloat(): boolean {
		return this.snorkel?.isAfloat ?? false;
	}

	/** A wave has come ashore (#1400). @param loud 0 to 1 */
	public hearWave(x: number, z: number, loud: number): void {
		if (this.walkState === 'walking') {
			this.walkSounds.wave({x, z}, loud, {...this.personPosition, yaw: this.walkYaw});
		}
	}

	/** Out of the garden under water (#1118): afloat, and not looking down so far that the face goes in again */
	public comeUp(): void {
		this.snorkel?.comeUp();
		this.freeNavigator.pitch = Math.min(this.freeNavigator.pitch, 0.2);
	}

	public get isRunKeyDown(): boolean {
		return this.freeNavigator?.isRunKeyDown ?? false;
	}

	public get isCrouching(): boolean {
		return this.freeNavigator?.isCrouching() ?? false;
	}

	public playReload(seconds: number): void {
		this.walkSounds.reload(seconds);
	}

	public playRifleCock(): void {
		this.walkSounds.cock();
	}

	/** Furniture that trembles right now, by `spotKey`: radians it is turned (#773) */
	public readonly shaking: Map<string, number> = new Map();
	/** Furniture that is opening or stands open, by place (#815) */
	public readonly opened: Map<string, {share: number; side: number}> = new Map();

	public playVoices(calls: VoiceCall[], scale: number): void {
		this.walkSounds.voices(calls, {...this.personPosition, yaw: this.walkYaw}, scale);
	}

	/** The last one told; null for one who breathes no more, undefined where there is no story */
	public strain: Strain;

	/** How hard the player breathes, besides from running */
	public setStrain(strain: Strain): void {
		this.strain = strain;
		this.walkSounds.setStrain(strain);
	}

	public get soundGraph(): SoundGraph {
		return this.walkSounds?.graph ?? null;
	}

	/** One of DOORS in sounds.js, or a recorded door */
	public playDoorSound(name: string): void {
		this.walkSounds.door(name);
	}

	public toggleWalk(): void {
		if (!canFly) {
			return;
		}

		if (!this.isFlying) {
			this.toggleFlight();
		}

		const wasWalking = this.walkState === 'walking';

		this.freeNavigator?.toggleWalk();

		if (wasWalking) {
			this.freeNavigator.rise();
		}
	}

	/** Stands in the street at this place */
	public walkToLatLon(lat: number, lon: number): void {
		if (!this.freeNavigator) {
			return;
		}

		const position = MathUtils.degrees2meters(lat, lon);

		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		this.freeNavigator.walkTo(position.x, position.y);
	}

	/**
	 * To coordinates somebody typed (#542). Null once they stand there, or a sentence why not: then they are where they were.
	 * `isFromSky`: they come down there from the air (#904)
	 */
	public async goToLatLon(lat: number, lon: number, isFromSky: boolean = false): Promise<string | null> {
		const landing = await findLanding(lat, lon);

		if (typeof landing === 'string') {
			return landing;
		}

		const {x, z} = this.personPosition;
		const isBackPossible = this.walkState === 'walking';

		this.teleport(landing.x, landing.z);
		// a link opened before is not where one is any more
		this.walkingFromLink = false;

		if (isFromSky) {
			this.freeNavigator.landFromSky();
		}

		if (await this.freeNavigator.waitForLanding(landing.isWater, GoTimeout)) {
			return null;
		}

		const problem = this.freeNavigator.isGroundMissing ?
			'那裡的地形一直載不下來，等一下再試' : '那裡沒有空地可以站，換近一點的地方試試';

		if (isBackPossible) {
			this.teleport(x, z);
			await this.freeNavigator.waitForLanding(null, GoTimeout);
		}

		return problem;
	}

	/** To a place of 「猜地點」 (#1100), looking that way: false when one does not stand there within `seconds` */
	public async visit(x: number, z: number, yaw: number, seconds: number, isWater: (x: number, z: number) => boolean = null): Promise<boolean> {
		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		this.freeNavigator.isThirdPerson = false;
		this.freeNavigator.walkToLink(x, z, yaw);
		this.walkingFromLink = false;

		return this.freeNavigator.waitForLanding(isWater, seconds);
	}

	/** On foot somewhere else, map units: like opening a link there (?debug) */
	public teleport(x: number, z: number): void {
		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		this.freeNavigator.walkToLink(x, z, this.walkYaw);
	}

	/** A few steps away, with the map already there (#537) */
	public stepTo(x: number, z: number): void {
		this.freeNavigator.stepTo(x, z);
	}

	/** In the map mode, a click on the ground stands the person there */
	private walkFromMap(clientX: number, clientY: number): void {
		if (this.mode !== NavigationMode.Ground) {
			return;
		}

		const {pitch, yaw} = this.groundNavigator.getCurrentState();

		// The camera stays where it is, so the same point is under the click
		this.preferFlight = true;
		this.activateNavigator(NavigationMode.Free);
		this.freeNavigator.pitch = pitch;
		this.freeNavigator.yaw = yaw;
		this.freeNavigator.toggleWalk();
		this.freeNavigator.drop(clientX, clientY);
	}

	/** Null from the whole map, where no ground is seen near enough */
	public pickGround(clientX: number, clientY: number): Vec3 | null {
		return this.activeNavigator === this.freeNavigator && this.freeNavigator.walkState !== 'placing' ?
			this.freeNavigator.pickGround(clientX, clientY) : null;
	}

	private clickEvent(e: MouseEvent): void {
		if (
			this.mode === NavigationMode.Ground &&
			Math.hypot(e.clientX - this.pressPoint.x, e.clientY - this.pressPoint.y) <= ClickSlop
		) {
			this.clickedPoint = {x: e.clientX, y: e.clientY};
		}
	}

	public setFlightSpeed(speed: number): void {
		this.freeNavigator?.setSpeed(speed);
	}

	public toggleThirdPerson(): void {
		this.freeNavigator?.toggleThirdPerson();
	}

	/** The pedals and arrows of a phone (#573); null when there are none */
	public setPads(pads: DriveInput | null): void {
		if (this.freeNavigator) {
			this.freeNavigator.pads = pads;
		}
	}

	/** The left thumb is on the picture, or its run goes on by itself */
	public get isStickUsed(): boolean {
		return this.freeNavigator?.isStickUsed ?? false;
	}

	public get isPushing(): boolean {
		return this.freeNavigator?.isPushing ?? false;
	}

	public nudgeTo(x: number, z: number): void {
		this.freeNavigator?.nudgeTo(x, z);
	}

	public get isCrouchToggled(): boolean {
		return this.freeNavigator?.isCrouchToggled ?? false;
	}

	public setCrouchToggled(value: boolean): void {
		if (this.freeNavigator) {
			this.freeNavigator.isCrouchToggled = value;
		}
	}

	public setFlightVerticalInput(value: number): void {
		if (this.freeNavigator) {
			this.freeNavigator.verticalInput = value;
		}
	}

	/** Switches between flying and the map mode, where the ground is dragged with the mouse */
	public toggleFlight(): void {
		if (!canFly || !this.activeNavigator) {
			return;
		}

		this.preferFlight = !this.isFlying;

		const state = this.activeNavigator.getCurrentState();

		// From the whole map there is nothing to fly over yet, so come down first
		state.distance = Math.min(state.distance, MaxFlightStartDistance);

		if (!this.preferFlight) {
			// The map mode looks from above, coming from the street it has to go up
			state.distance = Math.max(state.distance, MinMapStartDistance);
			state.pitch = Math.max(state.pitch, MinMapStartPitch);
		}

		this.updatePositionFromState(state);
		this.state = state;
	}

	private keyDownEvent(e: KeyboardEvent): void {
		const isTyping = document.activeElement instanceof HTMLInputElement;

		if (e.code === 'Tab' || (e.code === 'KeyF' && !isTyping && !e.ctrlKey && !e.metaKey && !e.repeat)) {
			e.preventDefault();

			// a key that does nothing on the live site is no press
			if (canFly) {
				pressed('flight-mode');
			}

			// On foot F does what the button says: back up into the air (#300)
			if (e.code === 'KeyF' && this.walkState === 'walking') {
				this.toggleWalk();
			} else {
				this.toggleFlight();
			}
		}
	}

	private mouseDownEvent(e: MouseEvent): void {
		e.preventDefault();
		this.pressPoint.x = e.clientX;
		this.pressPoint.y = e.clientY;

		if (e.button === 1 && !this.slippyNavigator.isEnabled) {
			this.wheelZoomScaleTarget = 1;
		}
	}

	private mouseUpEvent(e: MouseEvent): void {
		if (e.button === 1) {
			this.wheelZoomScaleTarget = 0;
		}
	}

	private updateHash(): void {
		// an address written now would skip the home page on the next visit
		// 「猜地點」 says nothing of where one is (#1100)
		if (this.awaiting || Menu.mode === 'guess') {
			return;
		}

		const [newState, changedByUser] = this.urlHandler.getStateFromHash();

		if (newState && changedByUser) {
			this.openLink(newState);
		} else {
			this.updateStateFromPosition();
		}

		// Not while on foot: a reload then wakes up at home again
		if (this.walkState !== 'off') {
			if (window.location.hash && !this.walkingFromLink) {
				window.history.replaceState(null, '', window.location.pathname + window.location.search);
			}
		} else if (this.tick % 30 === 0) {
			this.walkingFromLink = false;
			this.urlHandler.setHashFromState(this.state);
		}
	}

	public getCurrentStateHash(): string {
		return this.urlHandler.serializeControlsState(this.state);
	}

	public get isSlippyMapVisible(): boolean {
		return this.slippyNavigator.isEnabled || this.groundNavigator.slippyMapOverlayFactor > 0;
	}

	public get isTilesVisible(): boolean {
		// asked by the panels before the navigators exist
		return Boolean(this.groundNavigator?.isEnabled || this.freeNavigator?.isEnabled);
	}

	public get slippyMapAndTilesFactor(): number {
		if (this.slippyNavigator.isEnabled) {
			return 1;
		}

		return this.groundNavigator.slippyMapOverlayFactor;
	}

	public get northDirection(): number {
		if (this.groundNavigator && this.groundNavigator.isEnabled) {
			return this.groundNavigator.yaw;
		}

		if (this.isFlying) {
			return this.freeNavigator.yaw;
		}

		return 0;
	}

	public getGroundControlsTarget(): Vec3 {
		return this.groundNavigator.target;
	}

	public update(deltaTime: number): void {
		if (!this.camera) {
			this.initCameraAndNavigators();
		}

		if (this.clickedPoint) {
			this.walkFromMap(this.clickedPoint.x, this.clickedPoint.y);
			this.clickedPoint = null;
		}

		if (this.awaiting) {
			this.startFromMenu();
		}

		this.activeNavigator.update(deltaTime);

		if (this.groundNavigator.switchToSlippy) {
			this.groundNavigator.switchToSlippy = false;

			this.groundNavigator.disable();
			this.slippyNavigator.enable();
			this.slippyNavigator.syncWithCamera(this.groundNavigator);

			this.activeNavigator = this.slippyNavigator;
			this.mode = NavigationMode.Slippy;

			this.activeNavigator.update(deltaTime);
		}

		if (this.slippyNavigator.switchToGround) {
			this.slippyNavigator.switchToGround = false;

			this.slippyNavigator.disable();
			this.groundNavigator.enable();
			this.groundNavigator.syncWithCamera(this.slippyNavigator);

			this.activeNavigator = this.groundNavigator;
			this.mode = NavigationMode.Ground;

			this.activeNavigator.update(deltaTime);
		}

		if (this.wheelZoomScaleTarget !== this.wheelZoomScale) {
			const sign = Math.sign(this.wheelZoomScaleTarget - this.wheelZoomScale);

			this.wheelZoomScale += sign * deltaTime * WheelZoomFactor;
			this.wheelZoomScale = MathUtils.clamp(this.wheelZoomScale, 0, 1);

			const alpha = Easing.easeOutCubic(this.wheelZoomScale);

			this.camera.zoom(MathUtils.lerp(1, Config.CameraFOVZoomFactor, alpha));
		}

		this.snorkel?.showButton(getActionDock(), this.walkState === 'walking');
		this.snorkel?.playSound(this.soundGraph);

		this.walkSounds.update(deltaTime, this.walkState === 'walking', this.freeNavigator.isFootfall,
			this.freeNavigator.isCrouching(), Boolean(this.ride), this.freeNavigator.view);
		this.updateHash();

		++this.tick;
	}
}
