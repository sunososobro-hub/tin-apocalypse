// What is on the signs of the national freeways (#1440). `src/resources/highways.json` is made from OpenStreetMap by tools/highways: where a
// sign stands along the road, and which exit, kilometre or limit is on it. What the map does not have is not there either. No DOM here

/** A road and the way it goes: 1 and 北; the way is empty where the map does not say it */
export type HighwayRoad = [ref: string, way: string];
/** Its name, its name in English, its number, and up to three places it leads to. Empty where the map does not say it */
export type HighwayExit = [name: string, english: string, number: string, ...to: string[]];
/** Longitude and latitude in 1/100000 degrees, the way the traffic goes in degrees from north over east, what it is, its road, and what is on it */
export type HighwaySign = [lon: number, lat: number, heading: number, kind: number, road: number, ...what: number[]];

export interface HighwayData {
	source: string;
	made: string;
	roads: HighwayRoad[];
	exits: HighwayExit[];
	/** Where ramps leave or join, in 1/100000 degrees: there are lamps around them. By longitude, as the signs are */
	junctions: [lon: number, lat: number][];
	signs: HighwaySign[];
}

export const SignKinds = {
	/** An exit ahead: [exit, meters, the exit after it, kilometres to that one] */
	ahead: 0,
	/** At the exit: [exit] */
	exit: 1,
	/** A kilometre: [number] */
	km: 2,
	/** A speed limit: [km/h] */
	speed: 3
};

/** Words on a plate, in parts of its height: `x` and `y` of the middle of a line, or of its left end */
export interface SignWords {
	text: string;
	x: number;
	y: number;
	size: number;
	align: 'left' | 'center' | 'right';
	/** At most so wide: it gets narrower */
	wide: number;
	color?: string;
}

/** One plate. Everything is in parts of its height, x up to `wide` */
export interface SignFace {
	/** The same for plates that look the same */
	key: string;
	shape: 'green' | 'km' | 'speed';
	wide: number;
	words: SignWords[];
	/** The shield of a road: x, y of its middle, its height, and the number in it */
	shields: {x: number; y: number; size: number; ref: string}[];
	/** Arrows: middle, height and the way they point, 0 up and then clockwise in degrees */
	arrows: {x: number; y: number; size: number; turn: number}[];
	/** Yellow plates with black words on the green one: the number of the exit */
	tabs: {x: number; y: number; wide: number; high: number; text: string}[];
}

/** Width of the green plates and of the one with a kilometre, in parts of their height: as the models of meshmoor are */
export const GreenWide = 1.5;
export const KmWide = 0.5 / 0.7;

const isLong = (text: string, most: number): boolean => text.length > most;

/** 500 → 500 公尺, 2000 → 2 公里 */
export function tellDistance(meters: number): string {
	return meters < 1000 ? `${meters} 公尺` : `${Math.round(meters / 1000)} 公里`;
}

const createFace = (key: string, shape: SignFace['shape'], wide: number): SignFace => ({key, shape, wide, words: [], shields: [], arrows: [], tabs: []});

/** The name of an exit, as big as it gets, and what belongs to it */
function putExit(face: SignFace, [name, english, number, ...to]: HighwayExit, top: number): void {
	const middle = GreenWide / 2;
	const hasNumber = Boolean(number);

	if (hasNumber) {
		face.tabs.push({x: 0.07, y: 0.07, wide: 0.5, high: 0.2, text: `出口 ${number}`});
	}

	face.words.push({text: name, x: middle, y: top, size: isLong(name, 4) ? 0.24 : 0.31, align: 'center', wide: GreenWide - 0.16});

	if (english) {
		face.words.push({text: english, x: middle, y: top + 0.215, size: 0.11, align: 'center', wide: GreenWide - 0.16});
	} else if (to.length) {
		face.words.push({text: to.join('　'), x: middle, y: top + 0.215, size: 0.11, align: 'center', wide: GreenWide - 0.16});
	}
}

/** An exit that is still ahead */
export function getAheadFace(exit: HighwayExit, meters: number): SignFace {
	const face = createFace(`a ${exit.slice(0, 3).join()} ${meters}`, 'green', GreenWide);

	putExit(face, exit, 0.44);
	face.words.push({text: tellDistance(meters), x: GreenWide / 2, y: 0.865, size: 0.165, align: 'center', wide: GreenWide - 0.5});

	return face;
}

/** At the exit itself: its name and the arrow to it */
export function getExitFace(exit: HighwayExit): SignFace {
	const face = createFace(`e ${exit.slice(0, 3).join()}`, 'green', GreenWide);
	const [name, , number] = exit;

	face.words.push({text: '出口', x: 0.52, y: 0.28, size: 0.3, align: 'center', wide: 0.7});
	face.arrows.push({x: 1.2, y: 0.3, size: 0.4, turn: 45});

	if (number) {
		face.tabs.push({x: 0.1, y: 0.58, wide: 0.42, high: 0.3, text: number});
		face.words.push({text: name, x: 1, y: 0.73, size: isLong(name, 3) ? 0.19 : 0.25, align: 'center', wide: 0.82});
	} else {
		face.words.push({text: name, x: GreenWide / 2, y: 0.73, size: 0.24, align: 'center', wide: GreenWide - 0.16});
	}

	return face;
}

/** The road goes on: which one, which way, and its next exit */
export function getThroughFace([ref, way]: HighwayRoad, [name]: HighwayExit, kilometres: number): SignFace {
	const face = createFace(`t ${ref}${way} ${name} ${kilometres}`, 'green', GreenWide);

	face.shields.push({x: 0.3, y: 0.27, size: 0.4, ref});
	face.words.push({text: way ? `國道${ref}號 ${way}向` : `國道${ref}號`, x: 0.56, y: 0.27, size: 0.17, align: 'left', wide: GreenWide - 0.64});
	face.words.push({text: name, x: 0.1, y: 0.7, size: 0.25, align: 'left', wide: 0.85});
	face.words.push({text: `${kilometres} km`, x: GreenWide - 0.1, y: 0.7, size: 0.2, align: 'right', wide: 0.45});

	return face;
}

/** The digits stand one below the other where there are three */
export function getKmFace(km: number): SignFace {
	const face = createFace(`k ${km}`, 'km', KmWide);

	face.words.push({text: `${km}`, x: KmWide / 2, y: 0.42, size: 0.44, align: 'center', wide: KmWide - 0.1});
	face.words.push({text: 'km', x: KmWide / 2, y: 0.8, size: 0.2, align: 'center', wide: KmWide - 0.1});

	return face;
}

export function getSpeedFace(limit: number): SignFace {
	const face = createFace(`s ${limit}`, 'speed', 1);

	face.words.push({text: `${limit}`, x: 0.5, y: 0.52, size: limit > 99 ? 0.56 : 0.66, align: 'center', wide: 0.88, color: '#16181a'});

	return face;
}

/** What carries the plates of a sign, and the plates from left to right as the driver sees them */
export interface SignPlates {
	stand: 'gantry' | 'arm' | 'exit' | 'km' | 'speed';
	faces: SignFace[];
	/** Of the green plates on an arm: the first one is the smaller */
	isMedium?: boolean;
}

/** From so far before the exit the next one is on the sign too: over the whole road */
const Gantry = 1000;

export function getPlates(data: HighwayData, [, , , kind, road, ...what]: HighwaySign): SignPlates {
	switch (kind) {
		case SignKinds.ahead: {
			const [exit, meters, next, kilometres] = what;
			const ahead = getAheadFace(data.exits[exit], meters);

			return meters === Gantry && next !== undefined ?
				{stand: 'gantry', faces: [getThroughFace(data.roads[road], data.exits[next], kilometres), ahead]} : {stand: 'arm', faces: [ahead], isMedium: meters > Gantry};
		}

		case SignKinds.exit:
			return {stand: 'exit', faces: [getExitFace(data.exits[what[0]])]};
		case SignKinds.km:
			return {stand: 'km', faces: [getKmFace(what[0])]};
		default:
			return {stand: 'speed', faces: [getSpeedFace(what[0])]};
	}
}
