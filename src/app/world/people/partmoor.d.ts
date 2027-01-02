/** Types for the copies of partmoor's parts in /partmoor (a plain script that sets `globalThis.Partmoor`) */
interface PartmoorPerson {
	sex: 'male' | 'female';
	/** 0 young, 1 old */
	age?: number;
	/** Scale to the person's own height */
	tall: number;
	/** -1 thin to 1 heavy */
	weight?: number;
	mesh: {
		position: Float32Array;
		normal: Float32Array;
		uv: Float32Array;
		color: Float32Array;
		joints: Uint8Array;
		weights: Uint8Array;
		indices: Uint32Array;
		/** What each point is made of (readPerson.ts, `Stuff`); only the models have it */
		stuff?: Uint8Array;
	};
	bones: {name: string; parent: number; at: number[]; position: number[]}[];
}

/** Work that is spread over frames */
interface PartmoorDash {
	set(values: Record<string, string | number>): void;
	show(key: string, on: boolean): void;
	destroy(): void;
	hidden: boolean;
}

/** partmoor's `weatherstate`: the same object after every update */
interface PartmoorWeather {
	time: number;
	/** 0 to 1 */
	clouds: number;
	rain: number;
	wetness: number;
	/** Times the usual */
	mist: number;
	/** Which way the air goes, metres a second: x, z */
	wind: [number, number];
}

interface PartmoorWeatherState {
	readonly state: PartmoorWeather;
	readonly name: string;
	updateTo(time: number): PartmoorWeather;
	set(weather: string, options?: {at?: number; now?: boolean}): void;
}

interface PartmoorRain {
	object: any;
	uniforms: {uColor: {value: any}; uAlpha: {value: number}};
	update(deltaTime: number, camera: any, options: {amount?: number; wind?: [number, number]; inside?: boolean}): void;
}

interface PartmoorBudget {
	/** Steps or jobs that are left */
	readonly size: number;
	/** One step, or a generator with a step up to each `yield`. Lowest order first; the same key takes the place of the old one */
	add(work: () => unknown, options?: {order?: number; key?: unknown}): void;
	drop(key: unknown): boolean;
	run(milliseconds?: number): number;
}

/** Builds shaders and sends vertices beside the game, not in the frame that draws them first */
interface PartmoorWarmup {
	/** Something is still on its way */
	readonly busy: boolean;
	/** For what is not in the scene yet. One after the other, never fails */
	prepare(object: any): Promise<void>;
	/** Of a prepare still under way that has one of its materials, or null */
	waiting(object: any): Promise<void> | null;
}

interface PartmoorPictures {
	read(url: string, size: number, flipped?: boolean): Promise<Uint8ClampedArray | null>;
	open(blob: Blob, options?: ImageBitmapOptions, widest?: number): Promise<ImageBitmap>;
}

interface PartmoorMotionClip {
	name: string;
	seconds: number;
	metres: number;
}

/** Somebody with bones. The game sets where and how, the part works out `bones`: twelve numbers for each */
interface PartmoorMan {
	x: number;
	y: number;
	z: number;
	turn: number;
	scale: number;
	slopeX: number;
	slopeZ: number;
	look: {x: number; y: number; z: number} | null;
	carry: {L: number; R: number};
	readonly bones: Float32Array;
	readonly body: object;
	/** 1 for the nearest few */
	readonly detail: number;
	/** How far from the eye, metres */
	readonly away: number;
	/** Meters a second, as it really moves */
	readonly speed?: number;
	/** Left and right. `down`: it carries weight on a spot that stays, `x`, `z` in meters (map units through `scale`), 0 the heel or 1 the ball (`sole`).
	 * Only the nearest few have any (`detail`): for the others they are never down */
	readonly feet?: {down: boolean; x: number; z: number; turn: number; sole: number}[];
	/** False makes a fresh start: no steps from the last place to this one */
	ready: boolean;
	play(name: string, options?: {from?: number; to?: number; hold?: boolean; fade?: number; legs?: boolean; speed?: number}): void;
	stop(fade?: number): void;
	hand(side: 'L' | 'R'): {x: number; y: number; z: number};
}

interface PartmoorMotion {
	near: number;
	body(bones: PartmoorPerson['bones']): object;
	person(body: object, options: {style: string; seed: number}): PartmoorMan;
	update(people: PartmoorMan[], deltaTime: number, eye: {x: number; y: number; z: number}): void;
}

interface PartmoorRole {
	man: PartmoorMan;
	/** The frame in which they were last asked for */
	seen: number;
	/** Lying on the ground for so many seconds; not set for those who stand */
	down?: number;
	holding?: boolean;
}

/** partmoor's `actors`: who is in the picture and in which state */
interface PartmoorActors<T extends PartmoorRole> {
	shown: T[];
	near: number;
	begin(): void;
	put(who: object, options: {
		bones: PartmoorPerson['bones']; style: string; tall?: number;
		place: {x: number; y: number; z: number; turn: number; scale: number};
	}): T;
	hold(role: T, on: boolean, name: string | null, options?: Parameters<PartmoorMan['play']>[1], fade?: number): void;
	fell(who: object, name: string, options?: Parameters<PartmoorMan['play']>[1]): void;
	update(deltaTime: number, eye: {x: number; y: number; z: number}): void;
}

/** Meters, seconds, m/s, km; directions in degrees where it comes from, 0 north and 90 east. What is left out is the part's own */
interface PartmoorSeaState {
	windSpeed?: number;
	windFrom?: number;
	fetch?: number;
	swellHeight?: number;
	swellPeriod?: number;
	swellFrom?: number;
	choppiness?: number;
	foam?: number;
	/** Significant height it is never higher than */
	most?: number;
}

interface PartmoorSea {
	readonly tier: 'full' | 'light';
	/** Significant height, meters */
	readonly height: number;
	/** How long it has gone on */
	seconds: number;
	set(next: PartmoorSeaState): PartmoorSea;
	update(seconds: number, x?: number, z?: number): void;
	setOrigin(x: number, z: number): void;
	waves(input: {at: any; waterDepth?: any; shore?: any; spacing?: any}): {offset: any; slope: any; normal: any; foam: any; roughness: any};
	surfaceAt(x: number, z: number, place?: {waterDepth?: number; shore?: number}): {height: number; normal: number[]};
	dispose(): void;
}

/** partmoor's `weather`: what a real place has now, by the names of `fallback` */
interface PartmoorReport<T> {
	/** Always the same object, gliding to `target` */
	readonly values: T;
	readonly target: T;
	/** False: the game's own numbers */
	readonly live: boolean;
	readonly why: string;
	readonly missing: string[];
	/** May be called at any time: asks only for a new square of the map, or when the numbers are old */
	look(lat: number, lon: number): Promise<boolean>;
	step(seconds: number): T;
	jump(): T;
}

/** partmoor's `sit` */
interface PartmoorSeat {
	seatTop: number;
	grip: [number, number, number];
	gripRadius: number;
	floor: number;
	ankle: number[];
}

/** How one sits, where it is not as partmoor has it. Radians and metres; `side`, `roll`, `headRoll` and `headYaw` are towards +x */
interface PartmoorSitHow {
	hipBack?: number;
	hipFront?: number;
	reach?: number;
	lean?: {root?: number; chest?: number; head?: number};
	side?: number;
	roll?: number;
	headRoll?: number;
	headYaw?: number;
	/** How far the knee at +x and the one at -x point outwards */
	knees?: number[];
	footPitch?: number;
}

interface PartmoorSitPose {
	tracks: Map<string, number[]>;
	/** Takes a point of the resting head (1.70 m person) to the seat, metres */
	head: (point: [number, number, number]) => [number, number, number];
	headTurn: (direction: [number, number, number]) => [number, number, number];
	/** Where the wrists and ankles came to be, metres: right and left */
	wrists: [number, number, number][];
	ankles: [number, number, number][];
}

/** partmoor's `drive`: how big and how fast a vehicle is and where one sits in it. Metres and seconds */
interface PartmoorVehicleSpec {
	length: number;
	width: number;
	maxSpeed: number;
	reverseSpeed: number;
	acceleration: number;
	braking: number;
	/** How fast it loses speed with nothing held */
	drag: number;
	/** The tightest circle */
	turnRadius: number;
	/** Metres per second per second to the side that the tyres hold: fast means wide turns */
	grip: number;
	/** Two wheels lean into a turn, at most this many radians. 0 for the rest */
	lean: number;
	/** The driver's eyes from the middle of the vehicle on the ground */
	eye: {left: number; up: number; forward: number};
	/** The camera behind: how far from the middle, and the height of the point it looks over */
	chase: {back: number; up: number};
	/** How fast the wheel follows, 6 when left out */
	steerRate?: number;
	/** How fast it leans, 5 when left out */
	leanRate?: number;
	/** Weight, sliding, bumps: what is left out is off. The numbers are explained at the top of partmoor/drive/drive.js */
	feel?: {
		response?: number; slip?: number; handbrakeGrip?: number; handbrakeBrake?: number; align?: number; slope?: number;
		dive?: number; roll?: number; bank?: number; stiffness?: number; damping?: number;
		bounce?: number; scrape?: number; twist?: number; settle?: number; jolt?: number;
		tilt?: number; tiltRate?: number; tiltHeavy?: number; tiltEase?: number; rise?: number; circle?: number; steerBack?: number; lift?: number;
	};
	/** The camera's weight */
	camera?: {wide?: number; lag?: number; maxLag?: number; shake?: number; shakeSpeed?: number; shakeSeconds?: number; look?: number; buzz?: number; rush?: number};
}

/** `heading` 0 faces +z and turns towards +x (turning right makes it smaller) */
interface PartmoorPose {
	x: number;
	z: number;
	heading: number;
}

interface PartmoorDriveState extends PartmoorPose {
	/** Metres per second, negative backwards */
	speed: number;
	/** -1 full left to 1 full right, as the wheel is now */
	steer: number;
	/** Radians, positive to the right */
	lean: number;
	/** Metres run, backwards takes away: for wheels that turn */
	run: number;
	/** With `feel`, metres per second to the left */
	slide?: number;
	/** Radians, nose down is positive */
	pitch?: number;
	/** Radians, to the right is positive */
	roll?: number;
	/** The hardest hit of this frame: how fast into it, the way the vehicle is pushed, where on the vehicle in metres from its middle */
	hit?: {speed: number; x: number; z: number; left: number; forward: number} | null;
}

/** Trails the vehicle and shakes: `wide` in degrees, `x` to the side and `y` up in metres, `roll` in radians */
interface PartmoorDriveCamera {
	/** 0 to 1, how much of a hit is still shaking it */
	shock: number;
	heading: number;
	wide: number;
	x: number;
	y: number;
	/** radians to add to the heading for the driver's own eyes, and metres up for the engine's shake */
	look: number;
	buzz: number;
	roll: number;
}

/** partmoor's `ragdoll`: somebody who falls over */
interface PartmoorDoll {
	man: PartmoorMan;
	state: 'falling' | 'lying' | 'rising' | 'up';
	/** Hardest blow against the ground or a wall since the last update, metres per second */
	knock: number;
	/** Seconds in this state */
	time: number;
	rise(options?: {seconds?: number; turn?: number}): boolean;
	/** The middle of the hips */
	x: number;
	y: number;
	z: number;
}

interface PartmoorRagdolls {
	fall(man: PartmoorMan, options: {
		push: {x: number; y: number; z: number}; height?: number; spin?: number; velocity?: {x: number; y: number; z: number};
	}): PartmoorDoll;
	/** After motion.update() */
	update(seconds: number): void;
	release(man: PartmoorMan): boolean;
}

interface PartmoorDriveInput {
	/** 1 is the pedal down, -1 brakes and then backs up */
	throttle: number;
	/** 1 is right */
	steer: number;
	handbrake: boolean;
}

/** How deep a circle at (x, z) of `radius`, both in world units, is in something solid. 0 when free */
type PartmoorDepth = (x: number, z: number, radius: number) => number;

interface PartmoorRandom {
	/** A new list in another order */
	shuffle<T>(list: T[]): T[];
	(): number;
	int(a: number, b: number): number;
	pick<T>(list: T[], weights?: (item: T, index: number) => number): T;
	fork(name: string): PartmoorRandom;
}

/** partmoor/loader.js */
declare function loadPartmoor(game: string, options: {parts: string[]; keep?: boolean; pin?: string; local?: string}): Promise<typeof Partmoor>;

/** Ground shader profile: all geographic choices are owned by the game. */
interface PartmoorAlpineProfile {
	heightRange: [number, number];
	raggedHeight: number;
	distanceRange: [number, number];
	slopeRange: [number, number];
	patchSize: [number, number];
	patchOffset: number;
	usageRange: [number, number];
	bounds?: [number, number, number, number];
	gentleColors: [[number, number, number], [number, number, number]];
	steepColors: [[number, number, number], [number, number, number]];
	brightnessRange: [number, number];
	brightnessMix: number;
}

interface PartmoorSoilProfile {
	/** Joints of the concrete, as the fourth argument of `groundYard` */
	joints?: {size?: number; dark?: number; gaps?: number; cracks?: number; shade?: number};
	damp: [number, number, number];
	dry: [number, number, number];
	leaf: [number, number, number];
	straw: [number, number, number];
	gravel: [number, number, number];
	paving: [number, number, number];
	soilSize: number;
	soilLayer: number;
	coarseSize: number;
	coarseLayer: number;
	bladeSize: number;
	bladeLayer: number;
	stoneSize: number;
	stoneLayer: number;
	slabSize: number;
	slabLayer: number;
	soilNormal: number;
	grassNormal: number;
	grassSize: number;
	cover: number;
	stoneMix: number;
	earthMix: number;
	coarseMix: number;
	grime: any;
	block?: number;
}

/** partmoor's `menu`: the menu over a game */
interface PartmoorMode {
	id: string;
	label: string;
	sub?: string;
	hidden?: boolean;
	stat?: string;
	data?: Record<string, string>;
	color?: string;
	onPick?: () => void;
	/** A group, which opens and closes: one level deep */
	items?: PartmoorMode[];
}

interface PartmoorModeListOptions {
	parent?: HTMLElement;
	items: PartmoorMode[] | (() => PartmoorMode[]);
	selected?: string;
	/** The id of the group open at first */
	open?: string;
	keyboard?: boolean;
	colors?: {accent?: string; accentText?: string; text?: string; tag?: string};
}

interface PartmoorModeList {
	readonly element: HTMLElement;
	readonly footer: HTMLElement;
	readonly selected: string | null;
	readonly open: string | null;
	select(id: string): void;
	toggle(id: string): void;
	key(event: KeyboardEvent): boolean;
	update(next: Partial<PartmoorModeListOptions>): void;
	refresh(): void;
	destroy(): void;
}

/** A picture behind the home page: an address, or several tried in order; which place of it is seen on a wide and on an upright screen */
interface PartmoorHomeBackground {
	image: string | string[];
	at?: string;
	upright?: string;
}

/** partmoor's `homepage`: the whole home page out of one layout (partmoor#169) */
interface PartmoorHomeMode {
	id: string;
	/** The code name of what it does, when that is not its id */
	action?: string;
	label: string;
	sub?: string;
	color?: string;
	stat?: string;
	hidden?: boolean;
	items?: PartmoorHomeMode[];
	/** What lies behind while it is the chosen one (partmoor#237); 'keep' leaves the picture that is there */
	background?: PartmoorHomeBackground | 'keep';
}

type PartmoorHomeAction = (() => void) | {onPick: () => void; hidden?: boolean; sub?: string};
type PartmoorHomePiece = {text: string; href?: string; stat?: string} | {badge: string[]; label?: string} | {node: string};

interface PartmoorHomeLayout {
	background?: PartmoorHomeBackground;
	title?: string | PartmoorHomePiece;
	tagline?: string | {text: string; only?: string};
	colors?: Partial<Record<'accent' | 'accentText' | 'text' | 'tag' | 'shade' | 'panel' | 'edge' | 'badge', string>>;
	selected?: string;
	open?: string;
	modes?: PartmoorHomeMode[];
	foot?: PartmoorHomePiece[];
	corners?: Partial<Record<'top-right' | 'bottom-right' | 'bottom', PartmoorHomePiece[]>>;
}

interface PartmoorHomeOptions {
	parent?: HTMLElement;
	list?: (options: PartmoorModeListOptions) => PartmoorModeList;
	layout: PartmoorHomeLayout;
	actions?: Record<string, PartmoorHomeAction>;
	keyboard?: boolean;
}

interface PartmoorHomePage {
	readonly element: HTMLElement;
	readonly modes: PartmoorModeList | null;
	slot(name: string): HTMLElement;
	key(event: KeyboardEvent): boolean;
	update(next: Partial<Pick<PartmoorHomeOptions, 'layout' | 'actions'>>): void;
	destroy(): void;
}

interface PartmoorMenuItem {
	label?: string;
	onClick?: () => void;
	href?: string;
	key?: string;
	pressed?: boolean;
	keep?: boolean;
	stat?: string;
	data?: Record<string, string>;
	node?: HTMLElement;
}
/** The three columns of a wide screen with a mouse (partmoor#152) */
interface PartmoorMenuPanels {
	nav?: {
		compass?: () => {heading: number; text?: string} | null;
		items?: (layout: {desk: boolean}) => PartmoorMenuItem[];
		places?: (layout: {desk: boolean}) => PartmoorMenuItem[];
		placesTitle?: string;
	};
	help?: {mouse?: () => ['left' | 'right' | 'wheel' | 'move', string][]};
}
interface PartmoorMenuOptions {
	title?: string;
	panels?: PartmoorMenuPanels;
	/** Without an argument from a partmoor older than `panels`, which may still be the one loaded online */
	items?: (layout?: {desk: boolean}) => PartmoorMenuItem[];
	more?: (layout?: {desk: boolean}) => PartmoorMenuItem[];
	bottom?: () => PartmoorMenuItem[];
	quality?: {
		label: string; stat?: string; options: {value: string; label: string}[];
		value: () => string; pick: (value: string | number) => void;
		/** The level in use, said beside the switch in the columns */
		applied?: () => string;
	};
	keys?: () => [string, string][];
	links?: {label: string; href: string; icon?: 'github' | 'heart'; stat?: string}[];
	colors?: {accent?: string; accentText?: string; text?: string; panel?: string; shade?: string};
	resumeStat?: string;
	moreStat?: string;
	pause?: {add(why: string): void; remove(why: string): void};
	onClose?: () => void;
}
interface PartmoorMenu {
	readonly element: HTMLElement;
	readonly isOpen: boolean;
	open(): void;
	close(): void;
	update(next: PartmoorMenuOptions): void;
	refresh(): void;
	destroy(): void;
}

/** partmoor's `bends`: the road ahead and help in its bends (#1408), only there once app/vehicles/rideGuide.ts is loaded */
interface PartmoorRoadAhead {
	x: number;
	z: number;
	scale: number;
	every: number;
	points: [number, number][];
	ways: number[];
	curves: number[];
	halves: number[];
}
/** Metres along it, and to the right of its middle; `askew` radians the nose points to the right of it */
interface PartmoorRoadPlace {
	at: number;
	aside: number;
	askew: number;
	half: number;
}

/** partmoor's `drivepad`: a slider that steers and two pedals, for a phone (#840) */
type PartmoorPedal = 'gas' | 'brake';
interface PartmoorPedals {
	isHeld(pedal: PartmoorPedal): boolean;
	/** `finger` is the pedal it came down on; speed in metres per second, negative backwards */
	press(finger: PartmoorPedal, speed: number): void;
	lift(finger: PartmoorPedal): void;
	/** -1 all the way left, 1 all the way right */
	turn(steer: number): void;
	release(): void;
	step(speed: number): PartmoorDriveInput;
}
interface PartmoorDrivePad {
	readonly wheel: HTMLElement;
	readonly gas: HTMLButtonElement;
	readonly brake: HTMLButtonElement;
	/** Put away it lets go of everything */
	hidden: boolean;
	step(speed?: number): PartmoorDriveInput;
	/** Wires its parts anew: not for every frame */
	release(): void;
	destroy(): void;
}

/** Where a file of the model library is, by its path there or its code name (`assets`), see app/world/ModelLibrary.ts */
interface PartmoorAssets {
	readonly loaded: {ref: string; date?: string} | null;
	readonly missing: string[];
	open(): Promise<PartmoorAssets>;
	swap(entries: Record<string, any>, table?: Record<string, string>): void;
	known(name: string, how?: {level?: string; copy?: string}): string[];
	load<T>(name: string, how: {read: (data: ArrayBuffer) => T | Promise<T>; level?: string; copy?: string}): Promise<T>;
	shape(name: string): {min?: number[]; max?: number[]; sockets?: Record<string, number[][]>};
	latest(): Promise<{ref: string; date?: string}>;
}

/** partmoor's `device`: what the browser tells; what it keeps to itself is undefined */
interface PartmoorDeviceFacts {
	/** A finger is the main pointer */
	isPhone: boolean;
	/** Gigabytes, at the most 8 */
	memory?: number;
	cores?: number;
	/** Side of the largest picture the graphics card takes */
	largestPicture?: number;
}

declare const Partmoor: {
	createAssets(options: {
		game: string; newest?: boolean; slots?: Record<string, string>; copies?: Record<string, string>; levelCopyFirst?: boolean;
		shapes?: Record<string, {min?: number[]; max?: number[]; sockets?: Record<string, number[][]>}>;
		listMs?: number; pinnedMs?: number; setup?: () => Promise<void>;
		onMissing?: (path: string) => void; onError?: (message: string, error?: unknown) => void;
	}): PartmoorAssets;
	/** How far the last start got (`startlog`), see app/startRecord.ts */
	createStartLog(game: string, options?: {lastingSeconds?: number; safeAfter?: number; safe?: boolean; mayBeSafe?: boolean; storage?: Storage}): {
		readonly last: any; readonly fails: number; readonly safe: boolean; readonly seconds: number; readonly note: string;
		reach(step: string, about?: string): void; play(seconds: number): void; noteError(error: unknown): void;
		fail(error?: unknown, how?: {safe?: boolean}): void; forget(): void;
	};
	/** How often to draw (`pace`), see app/framePace.ts */
	createPace(options?: {slackMs?: number; under?: number}): {
		readonly gap: number; take(ms: number, rate?: number | null, how?: {minGapMs?: number} | null): boolean;
		cover(who: unknown, how: 'part' | 'all' | null): void; wantsPicture(): boolean;
	};
	freeTime(gap: number, rate: number, load: {code: number; card: number | null}, options?: {slackMs?: number; lowFps?: number; highFps?: number}): number;
	/** What this device can take (`device`), see app/device.ts */
	classifyDevice(facts: PartmoorDeviceFacts, options?: {memory?: number; cores?: number; picture?: number}): 'weak' | 'medium' | 'computer';
	readDevice(options?: {memory?: number}): PartmoorDeviceFacts;
	traceRoad(roads: readonly {points: [number, number][]; half: number; oneway: boolean}[], x: number, z: number, heading: number, options?: {
		scale?: number; reach?: number; behind?: number; near?: number; every?: number; snap?: number; turn?: number; smooth?: number;
	}): PartmoorRoadAhead | null;
	findOnRoad(road: PartmoorRoadAhead, x: number, z: number, heading: number): PartmoorRoadPlace | null;
	getNextBend(road: PartmoorRoadAhead, place: PartmoorRoadPlace, how: {hold: number; below: number; least?: number}):
		{distance: number; way: 1 | -1; speed: number; radius: number; turn: number; length: number} | null;
	createRideHelp(): {idle: number; slowing: number; following: number};
	helpRide(
		help: {idle: number; slowing: number; following: number}, input: PartmoorDriveInput, state: PartmoorDriveState, spec: PartmoorVehicleSpec,
		road: PartmoorRoadAhead | null, place: PartmoorRoadPlace | null,
		how: {slow?: {hold: number; brake: number; early?: number}; follow?: number; wait?: number; ease?: number; keep?: number}, seconds: number
	): PartmoorDriveInput;
	createPedals(options?: {standing?: number; slideSteer?: number}): PartmoorPedals;
	createDrivePad(options: {
		press: typeof Partmoor.press; speed?: () => number; parent?: HTMLElement;
		labels?: {wheel?: string; gas?: string; brake?: string};
		classes?: {wheel?: string; knob?: string; gas?: string; brake?: string; pedal?: string; pressed?: string};
		deadZone?: number; standing?: number; slideSteer?: number; css?: boolean;
	}): PartmoorDrivePad;
	createMenu(options: PartmoorMenuOptions): PartmoorMenu;
	/** The list of modes of the home page (partmoor#158) */
	createModeList(options: PartmoorModeListOptions): PartmoorModeList;
	/** Which picture lies behind while the row `id` is the chosen one: its own, that of its group, or that of the page */
	homePicture(modes: PartmoorHomeMode[], page: PartmoorHomeBackground, id: string): PartmoorHomeBackground | 'keep' | null;
	homeModes(modes: PartmoorHomeMode[], actions: Record<string, PartmoorHomeAction>): PartmoorMode[];
	createHomePage(options: PartmoorHomeOptions): PartmoorHomePage;
	createPause(options?: {whenHidden?: () => boolean; onChange?: (paused: boolean) => void}): {
		readonly paused: boolean; add(why: string): void; remove(why: string): void;
	};
	/** partmoor's `report` (server side: partmoor/server/report.js) */
	createReport(options?: {url?: string; perDay?: number}): {send(data: unknown, note?: string, shot?: string): Promise<{code: string} | {error: 'slow' | 'full' | 'big' | 'off'}>};
	/** TSL water of rivers, ponds and the sea (`water`), see three/waterSurface.ts */
	clearWaterNodes(tsl: any): {
		surface(input: any, look?: any): {color: any; light: any; roughness: any; normal: any; foam: any};
		drawnBefore(three: any, renderer: any, options?: {float?: boolean; stencil?: boolean}): {depth: any; behind: any};
	};
	/** The sea that rises (`seawaves`), see three/seaWaves.ts */
	createSeaWaves(three: any, tsl: any, options: {renderer?: any; tier?: 'auto' | 'full' | 'light'; north?: number[]} & PartmoorSeaState): PartmoorSea;
	SEA_WAVES: {shoreWidth: number};
	seaSheet(options?: {near?: number; far?: number; around?: number}): {position: Float32Array; spacing: Float32Array; index: Uint32Array};
	/** The picture it reads: size x size x 4 bytes */
	rippleNoise(size?: number): Uint8Array;
	/** TSL ground functions (`ground`); the game hands in three/tsl. Forwarded by three/groundNodes.ts */
	groundNodes(tsl: any): Record<'groundHash' | 'groundNoise' | 'groundBlend' | 'groundPlace' | 'groundTexture' | 'groundYard' | 'paintLine', (...args: any[]) => any>;
	/** Dirt on walls and paved ground (`grime`). Forwarded by three/grime.ts */
	grimeNodes(tsl: any, noise: {groundNoise: (p: any) => any}): {
		wallGrime(place: any, strength: any, look?: Record<string, any>): any;
		groundGrime(at: any, strength: any, look?: Record<string, any>): any;
	};
	GRIME: Record<'wall' | 'ground', Record<string, unknown>>;
	/** Old concrete outdoors (`concrete`). Forwarded by three/harbourConcrete.ts */
	concreteNodes(tsl: any, noises: {groundHash?: any; paintLine?: any}): {
		concreteFloor(place: {at: any; pixel: any; wetness?: any; low?: any; close?: any}, look?: Record<string, any>): {color: any; roughness: any; slope: any; water: any};
		/** The floor near the camera: joints that go down, broken edges, stones. What it gives goes to concreteFloor as `close` */
		concreteClose(place: {at: any; dx?: any; dy?: any; pixel: any; grit: any; view?: any; sun?: any}, look?: Record<string, any>): {at: any; lit: any; [name: string]: any};
		concreteWall(place: {at: any; pixel: any; wetness?: any; above?: any; below?: any}, look?: Record<string, any>): {color: any; roughness: any; slope: any; moss: any};
	};
	/** The picture concreteClose reads, worked out while it is called (0.15 s): one for the whole game */
	createConcreteGrit(three: any, options?: {size?: number; quick?: boolean}): any;
	/** Bare earth near the camera, with the same picture. Forwarded by three/closeGround.ts */
	soilNodes(tsl: any, noises: {groundHash: any}): {
		soilClose(place: {at: any; dx?: any; dy?: any; pixel: any; grit: any; view?: any; sun?: any; cover?: any; grass?: any; pressed?: any; wetness?: any}, look?: object):
			{at: any; color: any; roughness: any; slope: any; water: any; lit: any; [name: string]: any};
	};
	SOIL: Record<string, any>;
	/** Asphalt near the camera, with the same picture: cracks, holes and repairs that go down. Forwarded by three/closeGround.ts */
	asphaltNodes(tsl: any, noises: {groundHash: any}): {
		asphaltClose(place: {at: any; dx?: any; dy?: any; pixel: any; grit: any; view?: any; sun?: any; cover?: any; wetness?: any; low?: any;
			road?: any; seed?: any; track?: any; tired?: any; mend?: {edge: any; way: any; fresh?: any};}, look?: object):
			{at: any; color: any; roughness: any; slope: any; water: any; lit: any; near: any; road: any; paint: any; [name: string]: any};
	};
	ASPHALT: Record<string, any>;
	/** Blocks and slabs, and loose stones near the camera. Forwarded by three/closeGround.ts */
	pavingNodes(tsl: any, noises: {groundHash: any}): {
		pavingClose(place: {at: any; pixel: any; grit: any; tile?: any; [name: string]: any}, look?: object): {at: any; tile: any; near: any; [name: string]: any};
	};
	PAVING: Record<string, any>;
	gravelNodes(tsl: any, noises: {groundHash: any}): {
		gravelClose(place: {at: any; pixel: any; grit: any; [name: string]: any}, look?: object): {at: any; dx: any; dy: any; near: any; bare: any; [name: string]: any};
	};
	GRAVEL: Record<string, any>;
	BALLAST: Record<string, any>;
	/** Fields, tracks, sand and the floor of a wood near the camera. Forwarded by three/closeGround.ts */
	fieldNodes(tsl: any, noises: {groundHash: any}): Record<'fieldClose' | 'trackClose', (place: {run?: any; [name: string]: any}, look?: object) => {run: any; near: any; [name: string]: any}>;
	FIELD: Record<string, any>;
	TRACK: Record<string, any>;
	sandNodes(tsl: any, noises: {groundHash: any}): {sandClose(place: {washed?: any; [name: string]: any}, look?: object): {at: any; near: any; [name: string]: any}};
	SAND: Record<string, any>;
	woodlandNodes(tsl: any, noises: {groundHash: any}): {woodlandClose(place: {[name: string]: any}, look?: object): {at: any; near: any; bare: any; [name: string]: any}};
	WOODLAND: Record<string, any>;
	/** Where groundSoil has grass, and where its earth is trodden: hand it over as `grown` */
	groundSoilCover(tsl: any, input: {ground: any}, profile: {cover: number}, kit: {groundNoise: any}): {trodden: any; cover: any};
	groundSoil(tsl: any, input: {ground: any; land: any; grass: any; usage: any; usageAt?: (offset: any) => any; grown?: any; groundGrime: (at: any, strength: any) => any}, profile: PartmoorSoilProfile, kit: {groundHash?: any; groundNoise: any; groundTexture: any; groundYard: any}):
		{color: any; bump: any; soilBump: any; coarse: any; reached: any};
	groundAlpine(tsl: any, input: {at: any; height: any; slope: any; distance: any; usage: any; coarse: any; enabled?: any},
		profile: PartmoorAlpineProfile, noise?: (at: any) => any): {amount: any; color: any};
	groundAlpineShare(input: {at: [number, number]; height: number; slope: number; distance: number; usage: number; enabled?: number},
		profile: PartmoorAlpineProfile, noise?: (x: number, z: number) => number): number;
	/** Snow as a surface: its look, and how it takes every light. See docs/land.md of partmoor */
	snowNodes(tsl: any, look?: object, noises?: {groundHash: any; groundNoise: any}): {
		surface(input: {at: any; amount?: any; pixel?: any; normal?: any; hollow?: any}): {amount: any; color: any; roughness: any; normal: any};
	};
	addSnowLight(three: any, tsl: any, material: any, options: {amount?: any; at?: any; pixel?: any; noises?: object; [look: string]: any}): any;
	createActors<T extends PartmoorRole>(motion: PartmoorMotion, options?: {
		getHeight?: (x: number, z: number) => number | null;
		forget?: number; slopeReach?: number; lie?: number; sink?: number; sinkDepth?: number;
	}): PartmoorActors<T>;
	readStills(glb: ArrayBuffer, frames: Record<string, number>): Record<string, Map<string, number[]>[]>;
	bakePose(person: PartmoorPerson, tracks: Map<string, number[]>): {position: Float32Array; normal: Float32Array};
	shambleTracks(tracks: Map<string, number[]>): Map<string, number[]>;
	sitPose(person: PartmoorPerson, seat: PartmoorSeat, how?: PartmoorSitHow): PartmoorSitPose;
	closeHands(person: PartmoorPerson, seat: PartmoorSeat): Float32Array;
	createDriveState(pose: PartmoorPose): PartmoorDriveState;
	getVehiclePoint(pose: PartmoorPose, left: number, forward: number, scale: number): [number, number];
	getFootprint(pose: PartmoorPose, spec: PartmoorVehicleSpec, scale: number): {x: number; z: number; radius: number}[];
	/** One frame. The speed it hit something with, metres per second, or 0 */
	stepDrive(
		state: PartmoorDriveState, input: PartmoorDriveInput, spec: PartmoorVehicleSpec, seconds: number, scale: number, depth: PartmoorDepth,
		options?: {ground?: (x: number, z: number) => number}
	): number;
	createDriveCamera(pose: {heading: number}): PartmoorDriveCamera;
	stepDriveCamera(camera: PartmoorDriveCamera, state: PartmoorDriveState, spec: PartmoorVehicleSpec, seconds: number): PartmoorDriveCamera;
	/** A two-wheeler without its rider falls over and slides until `canLie` says no. True while it slides (0.77.0) */
	stepFallen(state: {x: number; z: number}, fallen: {share: number; vx: number; vz: number}, seconds: number, scale: number,
		canLie?: (x: number, z: number) => boolean, options?: {fallSeconds?: number; drag?: number}): boolean;
	createRagdolls(options: {
		ground: (x: number, z: number, y: number) => number | null;
		depth?: (x: number, z: number, radius: number, y: number) => number;
		gravity?: number; friction?: number; bounce?: number; stiff?: number;
	}): PartmoorRagdolls;
	getDistanceToVehicle(pose: PartmoorPose, spec: PartmoorVehicleSpec, x: number, z: number, scale: number): number;
	findVehicle<T extends {pose: PartmoorPose; spec: PartmoorVehicleSpec}>(
		vehicles: Iterable<T>, x: number, z: number, reach: number, scale: number
	): T | null;
	getExitSpot(
		pose: PartmoorPose, spec: PartmoorVehicleSpec, radius: number, scale: number, isFree: (x: number, z: number) => boolean
	): [number, number] | null;
	getDriveInput(keys: ReadonlySet<string>, stickX?: number, stickY?: number): PartmoorDriveInput;
	getDriverEye(pose: PartmoorPose, spec: PartmoorVehicleSpec, ground: number, scale: number): {x: number; y: number; z: number};
	getChaseCamera(
		pose: PartmoorPose, spec: PartmoorVehicleSpec, ground: number, yaw: number, pitch: number, scale: number,
		isBlocked: (x: number, y: number, z: number) => boolean
	): {x: number; y: number; z: number; distance: number};
	getForwardYaw(heading: number): number;
	/** partmoor's `sight`: how far to raise and draw in a camera so that it sees all targets past what is solid */
	findSightLift(
		camera: {x: number; y: number; z: number}, targets: {x: number; y: number; z: number}[], isSolid: (x: number, y: number, z: number) => boolean,
		options?: {maxLift?: number; liftStep?: number; maxPull?: number; pullStep?: number; step?: number; skip?: number}
	): {lift: number; pull: number; tilt: number; seen: boolean};
	easeSight(now: number, wanted: number, seconds: number, options?: {inSeconds?: number; outSeconds?: number}): number;
	createRandom(seed: number | string): PartmoorRandom;
	/** partmoor's `cables`: what hangs between two places. Points are [x, y, z] */
	cableHeight(a: number, b: number, sag: number, share: number): number;
	hangCable(from: number[], to: number[], sag: number, parts?: number): number[][];
	hangerPlaces(length: number, every: number): number[];
	findAnchor(
		top: number[], way: number[], groundAt: (x: number, z: number) => number | null, options?: {fall?: number; step?: number; reach?: number}
	): number[] | null;
	rodMatrix(from: number[], to: number[], radius: number, out?: number[] | Float32Array, at?: number): number[];
	/** three.js itself is `any` here, see app/three/three.d.ts */
	/** The sky, fill and haze per height of the sun */
	OUTDOOR_KEYS: {el: number; fill: number[]}[];
	/** Skin, cloth and hair in the light, on top of what the material does */
	addBodyLight(three: any, tsl: any, material: any, options: Record<string, unknown>): any;
	createOutdoorLight(three: any, tsl: any, options?: Record<string, unknown>): any;
	createBudget(options?: {ms?: number; onError?: (error: unknown) => void}): PartmoorBudget;
	createWeather<T>(options: {kind: 'sea' | 'land'; fallback: T; url?: string; online?: unknown; on?: (live: boolean) => void}): PartmoorReport<T>;
	createWeatherState(options?: Record<string, unknown>): PartmoorWeatherState;
	createRain(three: any, options?: Record<string, unknown>): PartmoorRain;
	createWarmup(three: any, options: {renderer: any; scene: any; camera: any; target?: () => any}): PartmoorWarmup;
	createTitleSign(options: {
		text: string; glyphs?: Record<string, {d: string}>; fill?: string; edge?: string; line?: string; slash?: string; parent?: Element;
	}): SVGSVGElement;
	createLoading(options: {
		title: string; steps: object; first: string; text: {slow: string; fail: string; reload: string}; slowMs: number;
	}): {step(name: string): void; done(): void};
	readMotions(file: ArrayBuffer): Record<string, PartmoorMotionClip>;
	createMotion(options: {
		motions: Record<string, PartmoorMotionClip>;
		styles: Record<string, {still: string[]; moves: string[]}>;
		near?: number;
	}): PartmoorMotion;
	createPeople(files: {male: ArrayBuffer; female: ArrayBuffer}): {
		make(seed: number, options?: {
			level?: number;
			sex?: 'male' | 'female';
			age?: 'young' | 'middle' | 'old';
			outfit?: 'jacket';
			sleeves?: boolean;
		}): PartmoorPerson;
	};
	/** Who number `seed` looks like: face, colours of skin and hair */
	faceOf(seed: number): {seed: number; [part: string]: number | number[]};
	/** A copy of a mesh with that face on its head; points are given as [from, to] */
	reface(mesh: PartmoorPerson['mesh'], face: {seed: number}, options: {
		neck: number;
		top?: number;
		head?: [number, number][];
		skin?: [number, number][];
		hair?: [number, number][];
	}): PartmoorPerson['mesh'];
	/** A small sheet that lies on a limb and bends with it: a wound, a bandage */
	wearOn(person: Pick<PartmoorPerson, 'mesh' | 'bones'>, options: {
		from: string;
		to: string;
		at?: number;
		long?: number;
		around?: number;
		facing?: number[];
		lift?: number;
		picture?: number[];
		rows?: number;
	}): PartmoorPerson['mesh'];
	createDash(options: {
		parent?: HTMLElement;
		side?: 'left' | 'right';
		x?: number;
		y?: number;
		edge?: 'top' | 'bottom';
		layout?: 'auto' | 'row' | 'column';
		className?: string;
		items: {
			key: string;
			label?: string;
			value: string | number;
			hidden?: boolean;
			unit?: string;
			max?: number;
			hint?: string;
			press?: () => void;
			draw?: (box: HTMLElement, value: number) => void;
		}[];
	}): PartmoorDash;
	placeAction(element: HTMLElement, options?: {side?: 'right' | 'center'; right?: number; bottom?: number; avoid?: HTMLElement[]; gap?: number}): {
		update(): void;
		destroy(): void;
	};
	/** The offer nearest to the way one looks, the first of equals; `yaw` 0 is towards +x */
	pickInteraction<T extends {x: number; z: number}>(offers: Iterable<T>, me: {x: number; z: number; yaw: number}): T | null;
	guardTouch(elements: HTMLElement[], options?: {during?: string}): () => void;
	press(element: HTMLElement, on: {down?(info: {x: number; y: number}): void; move?(dx: number, dy: number, info: {x: number; y: number}): void; up?(info: {x: number; y: number; ms: number; tap: boolean; cancelled: boolean}): void}): {destroy(): void};
	createScreen(options?: {onChange?(now: {kind: 'computer' | 'upright' | 'sideways'}): void}): {
		readonly kind: 'computer' | 'upright' | 'sideways';
		destroy(): void;
	};
	copyText(text: string): Promise<boolean>;
	shareIt(what: {title?: string; text?: string; url?: string; files?: File[]}, options?: {sheet?: boolean}): Promise<'shared' | 'copied' | 'closed' | 'failed'>;
	findSpared(load: {code: number; card: number | null}): 'code' | 'card' | null;
	createPictures(): PartmoorPictures;
	fitPicture(width: number, height: number, widest: number): {width: number; height: number};
	sendChangedAttributes(backend: any): boolean;
	sendChangedNumbers(backend: any): boolean;
	keepShaders(renderer: any): (() => number) | null;
	buildShadersBeside(renderer: any): boolean;
	createResolution(options: {
		base?: number;
		max?: number;
		blindMax?: number;
		step?: number;
		upAfter?: number;
		downAfter?: number;
		room?: number;
		full?: number;
		busy?: number;
		tries?: number;
	}): {
		readonly pixels: number;
		setBase(base: number): void;
		reset(): void;
		tick(ms: number, frame: {gap: number; beat: number; code: number; card: number | null; skip?: boolean}): -1 | 0 | 1;
	};
	createQuality(options: {
		maxLevel: number;
		start?: number;
		storageKey?: string;
		storage?: Storage;
		version?: string;
		load?: () => {code: number; card: number | null};
		apply: (level: number, why?: string, spared?: 'code' | 'card' | null) => void;
	}): {
		readonly level: number;
		readonly auto: boolean;
		tick(now: number): void;
		force(level: number): void;
		resumeAuto(): void;
	};
};
