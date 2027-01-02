// The numbers one tunes often (#416). src/resources/config.json, "tuning", changes them;
// docs/tuning.md says what each one does. Read them when they are used, not when a module loads.
import {setDay, setNight} from '../../street/story';

/** [usual, least, most] */
const Ranges = {
	game: {
		daySeconds: [240, 200, 7200],
		// the clock (#534): of one day, the share of the evening from 17:00 to the dark at 18:30, then of the dark until
		// 05:30; what is left is the light hours. How many more of the dead are out in the dark, times the usual
		duskShare: [0.23, 0.02, 0.3],
		darkShare: [0.6, 0, 0.65],
		nightHerd: [1.5, 1, 3],
		// running them over (#546): from this speed on it kills, m/s; how much of its speed the vehicle loses each time
		runKillSpeed: [6, 2, 30],
		runDrag: [0.05, 0, 0.5],
		awaySecondsPerDay: [3600, 60, 604800],
		shambleSpeed: [0.75, 0.1, 4],
		// jumping to where the chase is (#849): seconds between two jumps, and with nobody chasing how far from the living
		// one comes down, metres
		jumpRest: [60, 0, 600],
		jumpClosest: [30, 10, 100],
		jumpNear: [150, 40, 400],
		jumpFar: [200, 50, 500],
		// the fast ones (#614): share of the dead, and metres a second once they have noticed the player
		runnerShare: [0.3, 0, 1],
		runSpeed: [5, 0.5, 8],
		// the dead behind a phone's player (#712): how fast the held trigger turns round (radians a second), how far off it
		// looks for one, half of what counts as in front (radians), how many metres closer a charging one counts
		turnRate: [12, 1, 60],
		turnReach: [25, 3, 60],
		turnFront: [0.22, 0.02, 1.5],
		chargeLead: [5, 0, 30],
		// playing one of the dead (#855): the others stop so far behind, metres; with the player this near the one they are
		// after they run at this share and leave the last bite to him when he is this near, metres
		packBehind: [1.8, 1, 6],
		packNear: [10, 0, 40],
		packSlow: [0.6, 0.2, 1],
		packLeaveBite: [5, 0, 20],
		// the red edge: always for one this near, for one heard or coming up to the far one, metres; how many at most
		cueNear: [7, 0, 30],
		cueFar: [18, 3, 60],
		cueCount: [3, 0, 6],
		// one round of a burst drives one back this far, metres, and holds it this long, seconds
		hitPush: [0.18, 0, 1],
		hitStop: [0.6, 0, 3],
		// stepping aside (#713): a thumb on the walking side flicked left or right and lifted within so many seconds; how far
		// and how long the step is, the rest before the next, and how long one that missed stumbles
		flickSeconds: [0.22, 0.05, 0.6],
		dodgeDistance: [1.6, 0, 4],
		dodgeSeconds: [0.22, 0.05, 1],
		dodgeRest: [1.2, 0, 10],
		dodgeStumble: [1.5, 0, 5],
		sightDay: [14, 1, 60],
		sightNight: [7, 1, 60],
		lightReach: [60, 0, 300],
		callReach: [8, 0, 50],
		walkNoise: [6, 0, 30],
		fightNoise: [20, 0, 100],
		daysWithoutFood: [1.5, 0.2, 10],
		mealValue: [0.6, 0.05, 1],
		startMeals: [2, 0, 6],
		startMoney: [600, 0, 100000],
		daysToTurn: [2, 0.1, 14],
		daysToFester: [4, 0.1, 30],
		// shooting (#550): body hits that fell one, rounds in a magazine, seconds to change it. A head hit always fells
		pistolBody: [3, 1, 12],
		rifleBody: [2, 1, 12],
		pistolMag: [6, 1, 30],
		rifleMag: [10, 1, 60],
		reloadSeconds: [1.5, 0.2, 10],
		// the submachine gun (#571): rounds a second, in a magazine, into a body that fell one; radians a round is off at
		// first, how much more after a long burst, how far the muzzle climbs; seconds until it is steady again
		smgRate: [11, 1, 20],
		smgMag: [30, 1, 200],
		smgBody: [5, 1, 40],
		smgSpread: [0.022, 0, 0.3],
		smgBloom: [0.035, 0, 0.3],
		smgClimb: [0.05, 0, 0.5],
		smgSettle: [0.4, 0.05, 5],
		// the MG3 (#842): rounds a second, on a belt, into a body that fell one, how far the muzzle climbs, seconds to change the belt
		mg3Rate: [19, 1, 25],
		mg3Mag: [100, 1, 250],
		mg3Body: [3, 1, 40],
		mg3Climb: [0.09, 0, 0.5],
		mg3ReloadSeconds: [4.5, 0.5, 15],
		// looking along the sights (#567): how fast it is reached (1/s); of the usual, the view's height, turning and
		// walking; radians a round is still off
		aimRate: [10, 1, 60],
		aimFov: [0.53, 0.2, 1],
		aimTurn: [0.45, 0.1, 1],
		aimWalk: [0.55, 0.1, 1],
		aimSpread: [0.0006, 0, 0.1],
		// being taken hold of and bitten (#543)
		lungeSeconds: [0.6, 0.1, 3],
		struggleSeconds: [3, 0.5, 15],
		escapePresses: [6, 1, 40],
		coatBlocks: [2, 0, 10],
		biteDamage: [0.25, 0.01, 1],
		shoveStagger: [2, 0.2, 10],
		grabSafe: [1, 0, 10],
		regenDelay: [20, 0, 600],
		regenSeconds: [100, 5, 3600],
		// pushing them off before they take hold (#743): how near they must be, metres; up to this many it works in full,
		// from this many on only a little; how far each is driven then, metres, and how long it reels, seconds; the rest
		// before the next push
		pushReach: [1.5, 0.5, 4],
		pushFew: [2, 1, 20],
		pushCrowd: [5, 1, 40],
		pushDistance: [1.6, 0, 5],
		pushCrowdDistance: [0.5, 0, 5],
		pushStagger: [1, 0, 5],
		pushCrowdStagger: [0.4, 0, 5],
		pushRest: [3, 0, 30],
		// the leap of the one who plays the dead (#858): how far it reaches, metres; seconds before the next, and on the ground
		leapReach: [6, 2, 12],
		leapRest: [12, 0, 60],
		leapPin: [1.2, 0.3, 4],
		// thrown off a scooter (#529): the hit that does it, m/s, and the share of the health it costs then
		crashSpeed: [7, 2, 30],
		crashDamage: [0.15, 0, 1]
	},
	// how a new game opens (#431): shares of a cell's people dead at day `day` of the outbreak, by what the cell is
	start: {
		day: [30, 0, 365],
		// all three at 1: nobody but the player is alive (#499)
		hotDead: [1, 0, 1],
		homeDead: [1, 0, 1],
		ruralDead: [1, 0, 1],
		weeklyRise: [0.09, 0, 0.5],
		billhook: [1, 0, 1],
		pistol: [1, 0, 1],
		rounds: [6, 0, 24]
	},
	// what drives on the roads (#526): metres of lane for each vehicle, and how many of them are scooters. The longest bus fits in the least
	traffic: {
		townSpacing: [32, 15, 5000],
		mountainSpacing: [300, 15, 5000],
		scooterShare: [0.55, 0, 1],
		// of those, how many are motorcycles (#1335): in town, and on a road through mountains
		motoShare: [0.05, 0, 1],
		motoMountainShare: [0.3, 0, 1],
		// of the bays of parking lots (#1324), how many have a car in them
		parkedShare: [0.45, 0, 1],
		// motorways (#1438): metres of road for each vehicle, m/s on the road itself and on its ramps, how fast a big one
		// goes of that, m/s² at which they brake, and the seconds they stay behind the one before them
		motorwaySpacing: [45, 15, 5000],
		motorwaySpeed: [26.4, 8, 40],
		rampSpeed: [13.9, 5, 30],
		heavyPace: [0.87, 0.3, 1],
		motorwayBrake: [5, 2, 10],
		motorwayGap: [0.9, 0.3, 4],
		// where the lanes are known (#1439): metres of each lane for a vehicle, on the road itself and on its ramps, and how many
		// of those on the outer lane take an exit
		motorwayLaneSpacing: [62, 15, 5000],
		rampLaneSpacing: [110, 15, 5000],
		exitShare: [0.25, 0, 1],
		// whether somebody drives them in the scenery mode, 0 or 1 (#1460). The other ways to play go by `start` and the story
		relaxDriven: [1, 0, 1],
		// of those vehicles, how many there are on a phone: each one that drives costs more than one that stands
		relaxPhoneShare: [0.4, 0.05, 1]
	},
	// the motorcycle (#1335): what each number does is in docs/tuning.md. Speeds in m/s, leanMost in degrees, the rest as
	// partmoor's `drive` has them
	moto: {
		topSpeed: [33, 10, 60],
		pull: [6.5, 1, 15],
		kick: [0.35, 0, 2],
		topFade: [0.35, 0, 0.9],
		brake: [11, 3, 20],
		coast: [1.4, 0, 10],
		bars: [3.4, 1.5, 10],
		grip: [9.5, 3, 20],
		leanMost: [45, 10, 60],
		leanRate: [5.5, 0.5, 10],
		leanHeavy: [60, 5, 200],
		standUp: [0.2, 0, 0.9],
		brakeShare: [0.5, 0, 0.95],
		offRoad: [0.6, 0.1, 1],
		offSpeed: [12, 2, 60],
		offDrag: [5, 0, 20],
		crashAt: [9, 2, 40],
		steerIn: [5, 0.5, 20],
		steerBack: [9, 0.5, 20],
		noseDown: [0.09, 0, 0.3],
		noseUp: [0.07, 0, 0.3],
		wide: [24, 0, 40],
		horizonEyes: [0.45, 0, 1],
		horizonBehind: [0.15, 0, 1],
		lookIn: [0.3, 0, 0.8],
		lookBehind: [0.5, 0, 1],
		tremble: [0.007, 0, 0.05]
	},
	// the tongue of the one who plays the dead (#788): how far it reaches, metres; seconds until it can be shot again; half of
	// what counts as in front, radians
	tongue: {
		range: [9, 4, 15],
		rest: [4, 1, 30],
		half: [0.45, 0.1, 1.5]
	},
	light: {
		exposure: [1, 0.5, 1.8],
		haze: [1, 0, 5],
		mist: [1, 0, 5],
		windowGlow: [1.5, 0, 6],
		windowLit: [0.35, 0, 1],
		wallNight: [0.03, 0, 0.3],
		glassGlow: [0.7, 0, 2],
		streetLampPower: [90, 0, 400],
		streetPoolStrength: [0.28, 0, 1],
		flashlightPower: [25, 0, 400],
		carFirePower: [60, 0, 400],
		sun: [1, 0, 3],
		moon: [1, 0, 3],
		fill: [1, 0, 3],
		shadowBias: [-0.0002, -0.01, 0.01],
		shadowNormalBias: [0.05, 0, 1],
		shadowFar: [1, 0.25, 3],
		shadowSize: [1, 0.25, 2]
	},
	// the first bite of the game of the first of the dead (#860): the easy one is this far ahead and walks this slowly
	// (metres a second), notices only one this near, needs so long to get going and then runs this slowly; the coach says
	// 「靠近」 from this far. Until the very first bite (#918) another is set out after `patience` seconds, `lost` metres away,
	// `blind` seconds out of sight or `stall` seconds of walking without coming nearer; the teeth reach `reach` metres then,
	// `reachHalf` radians to either side
	firstBite: {
		ahead: [14, 6, 40],
		walk: [0.5, 0, 1.5],
		notice: [2, 0, 10],
		startle: [1.2, 0, 5],
		run: [2.2, 0.5, 3.5],
		near: [8, 3, 20],
		patience: [20, 5, 120],
		lost: [25, 10, 80],
		blind: [3, 0.5, 30],
		stall: [5, 1, 60],
		reach: [3, 1.9, 5],
		reachHalf: [1.6, 0.5, 3.15]
	},
	// the living who run out of breath (#860): after so many seconds of running one bends over for so long; over the
	// last `fade` seconds before it they stagger down to `stagger` metres a second; `ease`: seconds from the first dash to the jog
	winded: {
		after: [14, 6, 40],
		fade: [5, 1, 10],
		bent: [3.5, 1, 15],
		stagger: [0.9, 0.5, 3],
		ease: [2, 0, 6]
	},
	// playing one of the dead, the chase (#851): the player's dash (how long, the rest after it, metres a second, from how far
	// to how far, half of what counts as ahead, radians) and those of the others who go round to cut the way off (their
	// share, how far ahead of the one who runs they make for, how near they go straight at him, metres a second)
	chase: {
		pounceSeconds: [3, 0, 10],
		pounceRest: [8, 0, 60],
		pounceSpeed: [6, 4, 8],
		pounceFrom: [3, 0, 10],
		pounceReach: [18, 5, 40],
		pounceHalf: [0.5, 0.1, 1.5],
		flankShare: [0.4, 0, 1],
		flankAhead: [9, 0, 30],
		flankFrom: [4, 0, 20],
		flankSpeed: [5.5, 2, 7]
	},
	// how much the others of the dead help (#878): percent of the settings' slider, and how many of the last living they
	// leave to the player. A game with other values is off the list
	help: {
		percent: [90, 0, 100],
		leaveMe: [20, 0, 200]
	},
	// the page where one chooses (#427): x, y and bottom are percent of the stage, size is times the usual
	choose: {
		shade: [0, 0, 0.9],
		standX: [0, -40, 40],
		standBottom: [4.5, 0, 60],
		standSize: [1, 0.3, 2],
		personX: [0, -40, 40],
		personY: [0, -30, 30],
		personSize: [1, 0.5, 1.5],
		// the data panel on the right: its width, percent of the page, and how dark it is (#434)
		panelWidth: [42, 28, 60],
		panelDark: [0.92, 0, 1]
	}
};

/** Multipliers on what a material has by itself (roughness, metalness, strength of its normals), "materials" of config.json */
const Scale = [1, 0, 3];
const Rough = {roughness: Scale};
const Bumpy = {roughness: Scale, normal: Scale};
const Metal = {roughness: Scale, metalness: Scale, normal: Scale};
/** `grime`: strength of the dirt worked out in the shader (#503), 0 is clean */

/** Only what the material really has: nothing here is without effect */
const MaterialRanges = {
	terrain: {...Bumpy, grime: Scale},
	ground: {...Bumpy, grime: Scale},
	road: Bumpy,
	// how the asphalt has aged (#282, app/three/roadWear.ts): 1 is an old street, 0 none of it. Motorways and their ramps are kept well (#1443)
	roadWear: {piece: Scale, seam: Scale, track: Scale, oil: Scale, repair: Scale, crack: Scale, edge: Scale},
	motorwayWear: {
		piece: [0.3, 0, 3], seam: [0, 0, 3], track: [0.35, 0, 3], oil: [0, 0, 3], repair: [0, 0, 3], crack: [0, 0, 3], edge: [0, 0, 3]
	},
	paint: Rough,
	water: Bumpy,
	house: {...Metal, grime: Scale},
	model: Rough,
	foliage: Rough,
	tree: Rough,
	wire: Rough,
	car: Metal,
	glass: Rough,
	person: {...Bumpy, light: Scale},
	hands: Rough,
	// how the dirt of `grime` looks, not multipliers: these are the numbers themselves (partmoor `grime`, #522)
	wallGrime: {
		red: [0.68, 0, 1], green: [0.64, 0, 1], blue: [0.57, 0, 1], size: [1, 0.1, 10],
		footHeight: [0.32, 0.01, 2], footRagged: [0.9375, 0, 2], foot: [0.9, 0, 3], streak: [0.5, 0, 3], stain: [0.3, 0, 3],
		// this game's own, not partmoor's: how much of the mud is gone along some stretches of a wall, 0 is one even band (#989)
		footPatchy: [0.7, 0, 0.95]
	},
	groundGrime: {
		red: [0.74, 0, 1], green: [0.72, 0, 1], blue: [0.67, 0, 1], size: [1, 0.1, 10], patch: [0.7, 0, 3], spot: [0.45, 0, 3]
	},
	// old concrete of harbours (#1334), the numbers themselves too: partmoor `concrete`, by its names. Red, green and blue multiply the picture
	quay: {
		red: [0.825, 0, 2], green: [0.848, 0, 2], blue: [0.908, 0, 2], normal: [1, 0, 3],
		tone: [0.5, 0, 2], stain: [0.42, 0, 1], stainSize: [3, 0.5, 20], stainShare: [0.4, 0, 1], ring: [0.15, 0, 1], salt: [0.1, 0, 1],
		worn: [0.35, 0, 1], patch: [0.3, 0, 1], seam: [0.7, 0, 1], seamX: [6, 1, 50], seamZ: [7.5, 1, 50], turn: [0, -3.15, 3.15],
		standing: [0.08, 0, 1], stainEdge: [0.22, 0.001, 1], stainStretch: [2.2, 1, 10],
		// the joints: how dark what fills them is, and the dirt where nothing does. Half as wide as `gap`
		seamShade: [0.62, 0, 2], openShade: [0.42, 0, 2], gap: [0.012, 0, 0.1],
		// close to the camera, computers only (#1375): partmoor `concreteClose`, by its names. Meters for the last of each line
		grain: [1.2, 0, 3], bare: [0.45, 0, 1], chip: [1, 0, 2], crack: [1, 0, 1], corner: [0.25, 0, 1], gapDepth: [0.018, 0.001, 0.1],
		step: [0.006, 0, 0.05], cornerDrop: [0.008, 0, 0.05],
		// this game's own: how much grows at walls, poles and roads, and in the joints. Nothing grows anywhere else
		grassEdge: [0.5, 0, 1], grassSeam: [0.08, 0, 1]
	},
	// what differs on top of a breakwater, where hardly anything drives: times those of `quay`
	breakwater: {shade: [0.94, 0, 2], stain: [1.1, 0, 2], worn: [0.5, 0, 2], bare: [1.2, 0, 3]},
	// the wall of a quay down to the water
	quayWall: {
		red: [0.72, 0, 2], green: [0.725, 0, 2], blue: [0.735, 0, 2], tone: [0.6, 0, 2],
		streak: [0.7, 0, 1], streakShare: [0.5, 0, 1], streakLength: [1.8, 0.1, 20], moss: [0.9, 0, 1], mossHeight: [1, 0.05, 10],
		mossRed: [0.42, 0, 1], mossGreen: [0.45, 0, 1], mossBlue: [0.33, 0, 1], form: [0.35, 0, 1], formHeight: [1.2, 0.2, 10]
	},
	// the wall against the sea
	seaWall: {
		red: [0.6, 0, 2], green: [0.603, 0, 2], blue: [0.61, 0, 2], tone: [0.7, 0, 2],
		streak: [0.9, 0, 1], streakShare: [0.8, 0, 1], streakLength: [3.4, 0.1, 20], moss: [0.6, 0, 1], mossHeight: [0.5, 0.05, 10],
		mossRed: [0.42, 0, 1], mossGreen: [0.45, 0, 1], mossBlue: [0.33, 0, 1], form: [0.5, 0, 1], formHeight: [1.2, 0.2, 10]
	},
	// viaducts, piers, columns and the tunnel of the scenery train (#1392)
	trainConcrete: {
		red: [1, 0, 2], green: [1, 0, 2], blue: [1, 0, 2], normal: [1, 0, 3], tone: [0.5, 0, 2],
		streak: [0.45, 0, 1], streakShare: [0.4, 0, 1], streakLength: [1.4, 0.1, 20]
	}
};

const Whole = ['startMeals', 'day', 'billhook', 'pistol', 'rounds', 'pistolBody', 'rifleBody', 'pistolMag', 'rifleMag', 'smgMag', 'smgBody', 'escapePresses', 'coatBlocks', 'cueCount', 'relaxDriven'];

type Groups = {[G in keyof typeof Ranges]: Record<keyof typeof Ranges[G], number>};

export const Tuning = {} as Groups;

type MaterialGroups = {[G in keyof typeof MaterialRanges]: Record<keyof typeof MaterialRanges[G], number>};

export const Materials = {} as MaterialGroups;

/** Every number of `into` goes back to the usual one unless `raw` has a sensible one for it */
function take(into: object, allRanges: Record<string, Record<string, number[]>>, raw: unknown): void {
	for (const [group, ranges] of Object.entries(allRanges)) {
		const given = (raw as any)?.[group];
		const values: Record<string, number> = {};

		for (const [name, [usual, least, most]] of Object.entries(ranges)) {
			const value = given?.[name];
			const fits = Number.isFinite(value) && value >= least && value <= most && (!Whole.includes(name) || Number.isInteger(value));

			values[name] = fits ? value : usual;
		}

		(into as any)[group] = values;
	}
}

/** Colours of partmoor's `outdoor`, by its names */
const KeyColors = ['fill', 'sun', 'zenith', 'horizon'] as const;

/** One row for a height of the sun. A colour that is not there keeps partmoor's: it must not be `undefined` either */
export type LightKey = {el: number} & {[C in typeof KeyColors[number]]?: number[]};
/** Sun/sky table from config tuning.light.keys (#448); empty means partmoor's own table */
export let LightKeys: LightKey[] = [];

function takeKeys(raw: unknown): LightKey[] {
	const given = (raw as any)?.light?.keys;

	if (!Array.isArray(given)) {
		return [];
	}

	const isColor = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every(n => Number.isFinite(n) && n >= 0 && n <= 10);
	const keys: LightKey[] = [];

	for (const row of given) {
		if (!Number.isFinite(row?.el) || row.el < -30 || row.el > 90) {
			continue;
		}

		const key: LightKey = {el: row.el};

		// `sky` is the older name of `zenith`
		for (const [name, color] of [['zenith', row.sky], ...KeyColors.map(c => [c, row[c]])] as [typeof KeyColors[number], unknown][]) {
			if (isColor(color)) {
				key[name] = color;
			}
		}

		if (Object.keys(key).length > 1) {
			keys.push(key);
		}
	}

	return keys.slice(0, 16);
}

/** The colour grade on top of the picture (#520), partmoor `outdoor`'s `film` by its names. Its own values are the usual ones */
export const FilmRanges = {
	saturation: [1.04, 0, 2],
	curve: [0.2, 0, 1]
};
/** [red, green, blue] that the dark and the light parts are multiplied by */
export const FilmTints = {
	shadows: [0.985, 0.995, 1.03],
	highlights: [1.03, 1, 0.965]
};
const TintRange = [0.5, 1.5];

export let Film: {saturation: number; curve: number; shadows: number[]; highlights: number[]};

function takeFilm(raw: unknown): typeof Film {
	const given = (raw as any)?.light?.film;
	const number = ([usual, least, most]: number[], value: any): number => Number.isFinite(value) && value >= least && value <= most ? value : usual;
	const tint = (name: keyof typeof FilmTints): number[] => {
		const value = given?.[name];
		const fits = Array.isArray(value) && value.length === 3 && value.every(n => Number.isFinite(n) && n >= TintRange[0] && n <= TintRange[1]);

		return [...(fits ? value : FilmTints[name])];
	};

	return {
		saturation: number(FilmRanges.saturation, given?.saturation),
		curve: number(FilmRanges.curve, given?.curve),
		shadows: tint('shadows'),
		highlights: tint('highlights')
	};
}

/** Every share at 1: the player is the only one alive, indoors and out (#499) */
export const nobodyAlive = (): boolean => [Tuning.start.hotDead, Tuning.start.homeDead, Tuning.start.ruralDead].every(part => part === 1);

export function applyTuning(raw?: unknown): void {
	take(Tuning, Ranges, raw);
	LightKeys = takeKeys(raw);
	Film = takeFilm(raw);
	setDay(Tuning.game.daySeconds);
	setNight(Tuning.game.duskShare, Tuning.game.darkShare);
}

export function applyMaterials(raw?: unknown): void {
	take(Materials, MaterialRanges, raw);
}

applyTuning();
applyMaterials();
