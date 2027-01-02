// Which cars drive in Taiwan, and where (#261). Pure numbers: no drawing. The bodies and wheels are those of the library

/** How big a road is */
export enum RoadRank {
	/** Alleys and side streets: no buses */
	Lane,
	Street,
	Main
}

const StreetClasses = ['tertiary', 'tertiary_link'];
const MainClasses = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link'];

export function getRoadRank(roadClass: string): RoadRank {
	return MainClasses.includes(roadClass) ? RoadRank.Main : StreetClasses.includes(roadClass) ? RoadRank.Street : RoadRank.Lane;
}

export interface Axle {
	/** One wheel, file name in the library */
	wheel: string;
	/** The outer wheel, from the middle of the car: to the side, up, to the front. Meters */
	at: [number, number, number];
	/** Of the wheel */
	size?: number;
	/** Trucks have a second wheel inside of it: how far to the side that one is. The outer one then shows its hollow side */
	inner?: number;
}

/** sRGB; the second one is for the band or the lower half of a bus, the canvas or the box of a truck */
export type Paint = [body: number, accent?: number];

export interface CarKind {
	/** File name in the library */
	body: string;
	/** 估：每一百輛裡有幾輛 */
	share: number;
	/** The same on a mountain road, where it is not `share` */
	mountain?: number;
	/** The same on a motorway (#1438): more trucks and coaches, hardly any of those that only go about a town */
	motorway?: number;
	/** The smallest road it uses */
	from: RoadRank;
	length: number;
	width: number;
	/** From front to rear */
	axles: Axle[];
	/** Any of these, all as likely */
	paints: Paint[];
}

// 估：台灣街上白、銀、灰、黑佔八成多
const White: Paint = [0xDCDDDA];
const Silver: Paint = [0xB4B8BB];
const Grey: Paint = [0x5C6166];
const Black: Paint = [0x16181B];
const Everyday: Paint[] = [
	White, White, White, White, White, Silver, Silver, Silver, Silver, Grey, Grey, Grey, Black, Black, Black,
	[0x7A1518], [0x1E3558], [0x6E6250]
];

const axle = (wheel: string, x: number, y: number, z: number, size?: number, inner?: number): Axle =>
	({wheel, at: [x, y, z], size, inner});

/** One line for each body in `vehicles/cars` of the library, and the pickup beside that folder. Sizes and wheels: the models say them themselves, these stand until they have come (`applyCarSockets`) */
export const CarKinds: CarKind[] = [
	{
		body: 'sedan_body', share: 24, from: RoadRank.Lane, length: 4.66, width: 1.8, paints: Everyday,
		axles: [axle('car_wheel_alloy', 0.785, 0.32, 1.4), axle('car_wheel_alloy', 0.785, 0.32, -1.3)]
	}, {
		body: 'hatchback_body', share: 14, from: RoadRank.Lane, length: 4.15, width: 1.8, paints: Everyday,
		axles: [axle('car_wheel_cap', 0.775, 0.32, 1.28), axle('car_wheel_cap', 0.775, 0.32, -1.3)]
	}, {
		body: 'citycar_body', share: 7, motorway: 3, from: RoadRank.Lane, length: 3.43, width: 1.55,
		paints: [...Everyday, [0x7FB0C4], [0xC9A93B], [0x9FB59A]],
		axles: [axle('car_wheel_cap', 0.655, 0.28, 1.22, 0.875), axle('car_wheel_cap', 0.655, 0.28, -1.2, 0.875)]
	}, {
		body: 'sedan_90s_body', share: 6, from: RoadRank.Lane, length: 4.45, width: 1.7,
		paints: [White, Silver, Silver, [0x385F50], [0x9A8F78], [0x6B1F24], [0x1E3558]],
		axles: [axle('car_wheel_cap', 0.745, 0.3, 1.32, 0.9375), axle('car_wheel_cap', 0.745, 0.3, -1.25, 0.9375)]
	}, {
		body: 'coupe_body', share: 1.5, from: RoadRank.Lane, length: 4.38, width: 1.8,
		paints: [White, Grey, Black, [0x9C1B1E], [0x1C3F7A]],
		axles: [axle('car_wheel_alloy', 0.795, 0.335, 1.36, 1.047), axle('car_wheel_alloy', 0.795, 0.335, -1.26, 1.047)]
	}, {
		body: 'suv_small', share: 16, from: RoadRank.Lane, length: 4.18, width: 1.8, paints: Everyday,
		axles: [axle('suv_wheel', 0.775, 0.335, 1.29), axle('suv_wheel', 0.775, 0.335, -1.29)]
	}, {
		body: 'suv_family', share: 14, from: RoadRank.Lane, length: 4.73, width: 1.86, paints: Everyday,
		axles: [axle('suv_wheel', 0.8, 0.365, 1.38, 1.09), axle('suv_wheel', 0.8, 0.365, -1.38, 1.09)]
	}, {
		body: 'mpv', share: 6, from: RoadRank.Lane, length: 4.8, width: 1.86, paints: [White, White, Silver, Grey, Black, Black],
		axles: [axle('suv_wheel', 0.79, 0.335, 1.46), axle('suv_wheel', 0.79, 0.335, -1.46)]
	}, {
		body: 'van_box', share: 6, from: RoadRank.Lane, length: 4.84, width: 1.7, paints: [White, White, White, Silver],
		axles: [axle('van_wheel', 0.735, 0.32, 1.42), axle('van_wheel', 0.735, 0.32, -1.2)]
	}, {
		body: 'taxi_estate', share: 6, motorway: 3, from: RoadRank.Lane, length: 4.69, width: 1.8, paints: [[0xF2B200]],
		axles: [axle('suv_wheel', 0.75, 0.32, 1.36, 0.955), axle('suv_wheel', 0.75, 0.32, -1.36, 0.955)]
	}, {
		// 山路一半以上是它（so 哥 2026-12-26，#261）
		body: 'pickup_body', share: 6, mountain: 180, from: RoadRank.Lane, length: 5.71, width: 1.95,
		paints: [White, White, Silver, Grey, Grey, Black, [0x2F4A3A], [0x1E3558], [0x7A1518], [0x8A7A5C]],
		axles: [axle('offroad_wheel', 0.85, 0.44, 1.62), axle('offroad_wheel', 0.85, 0.44, -1.68)]
	}, {
		body: 'truck_flatbed', share: 9, motorway: 14, from: RoadRank.Lane, length: 4.16, width: 1.6, paints: [[0x2A5FA5], [0x2A5FA5], White],
		axles: [axle('truck_wheel_small', 0.635, 0.29, 1.27), axle('truck_wheel_small', 0.64, 0.29, -1.16)]
	}, {
		body: 'truck_canvas', share: 4, motorway: 14, from: RoadRank.Lane, length: 5.33, width: 1.9,
		paints: [[0x2A5FA5, 0x2F4A3A], [0xDCDDDA, 0x2C5A8C], [0xDCDDDA, 0x2F4A3A]],
		axles: [axle('truck_wheel_small', 0.7, 0.325, 1.86, 1.12), axle('truck_wheel_small', 0.775, 0.325, -1.28, 1.12, 0.565)]
	}, {
		body: 'truck_box', share: 3, motorway: 14, from: RoadRank.Lane, length: 6.17, width: 2.1,
		paints: [[0xDCDDDA, 0xDCDDDA], [0xDCDDDA, 0xB4B8BB], [0x2A5FA5, 0xDCDDDA]],
		axles: [axle('truck_wheel', 0.775, 0.38, 2.1, 0.95), axle('truck_wheel', 0.865, 0.38, -1.62, 0.95, 0.605)]
	}, {
		body: 'truck_garbage', share: 0.8, motorway: 0, from: RoadRank.Lane, length: 7.2, width: 2.3, paints: [[0xEDC54B, 0xEDC54B]],
		axles: [axle('truck_wheel', 0.9, 0.46, 2.62, 1.15), axle('truck_wheel', 0.965, 0.46, -1.3, 1.15, 0.65)]
	}, {
		body: 'truck_mixer', share: 0.8, motorway: 2, from: RoadRank.Street, length: 7.99, width: 2.5,
		paints: [[0x3F8681, 0xDCDDDA], [0xDCDDDA, 0xDCDDDA], [0xC9762B, 0xDCDDDA]],
		axles: [
			axle('truck_wheel', 1, 0.52, 3.15, 1.3), axle('truck_wheel', 1.065, 0.52, -1.12, 1.3, 0.715),
			axle('truck_wheel', 1.065, 0.52, -2.48, 1.3, 0.715)
		]
	}, {
		body: 'ambulance', share: 0.5, motorway: 0.3, from: RoadRank.Lane, length: 5.59, width: 2, paints: [[0xDCDDDA, 0xCB1D1D]],
		axles: [axle('service_wheel_small', 0.865, 0.335, 1.75), axle('service_wheel_small', 0.865, 0.335, -1.55)]
	}, {
		body: 'police_car', share: 0.8, motorway: 1, from: RoadRank.Lane, length: 4.9, width: 1.86, paints: [[0xDCDDDA, 0x1D45AE]],
		axles: [axle('service_wheel_small', 0.775, 0.335, 1.4), axle('service_wheel_small', 0.775, 0.335, -1.4)]
	}, {
		body: 'fire_engine', share: 0.3, motorway: 0.1, from: RoadRank.Street, length: 8.51, width: 2.5, paints: [[0xBC1916, 0xF5F5EE]],
		axles: [axle('service_wheel_large', 1.075, 0.478, 2.75), axle('service_wheel_dual', 1.075, 0.478, -1.75)]
	}, {
		body: 'bus_city', share: 2.5, motorway: 0.5, from: RoadRank.Street, length: 11.92, width: 2.5,
		paints: [[0xDCDDDA, 0x1F8A7D], [0xDCDDDA, 0x2B62A8], [0xDCDDDA, 0xD9742B]],
		axles: [axle('service_wheel_large', 1.085, 0.478, 3.25), axle('service_wheel_dual', 1.085, 0.478, -2.7)]
	}, {
		body: 'coach', share: 1.5, motorway: 6, from: RoadRank.Main, length: 12.22, width: 2.5,
		paints: [[0xDCDDDA, 0xB3242B], [0xDCDDDA, 0x24508F], [0xD9C38C, 0x7A4A1E]],
		axles: [axle('service_wheel_large', 1.085, 0.478, 3.3), axle('service_wheel_dual', 1.085, 0.478, -3.05)]
	}
];

/** Of each wheel that has arrived: the radius its own file gives */
const WheelRadii: Map<string, number> = new Map();

const isPoint = (point: number[]): boolean => point?.length === 3 && point.every(Number.isFinite);

/**
 * What a model says of itself (`extras.sockets` in meshmoor, docs/vehicle-sockets.md there) over the numbers above, which stay
 * for as long as the model has not come, or says nothing (#525). Changed in place: traffic, hits and riding read `CarKinds`.
 * A body says its size and where its wheels are, a wheel how big it is
 * @param name of a body or a wheel
 */
export function applyCarSockets(name: string, sockets: Record<string, number[][]> = {}): void {
	const radius = sockets.wheel_radius?.[1]?.[1];

	if (radius > 0) {
		WheelRadii.set(name, radius);
	}

	for (const kind of CarKinds.filter(({body}) => body === name)) {
		const [min, max] = sockets.vehicle_footprint ?? [];

		if (isPoint(min) && isPoint(max) && max[0] > min[0] && max[2] > min[2]) {
			kind.width = max[0] - min[0];
			kind.length = max[2] - min[2];
		}

		// the left ones, front to rear; the right ones mirror them
		const wheels = Object.keys(sockets)
			.filter(key => key.startsWith('wheel_') && !key.endsWith('_in') && sockets[key][0]?.[0] > 0)
			.map(key => ({key, at: sockets[key][0]}))
			.filter(({at}) => isPoint(at) && at[1] > 0)
			.sort((a, b) => b.at[2] - a.at[2]);

		if (wheels.length !== kind.axles.length) {
			continue;
		}

		kind.axles.forEach((axle, i) => {
			const {key, at: [x, y, z]} = wheels[i];

			// the size it had, until the wheel itself says how big it is
			axle.size = (axle.size ?? 1) * y / axle.at[1];
			axle.at = [x, y, z];
			// an `_embedded_in` one is part of the wheel's own file
			axle.inner = sockets[`${key}_in`]?.[0]?.[0] ?? axle.inner;
		});
	}

	for (const {axles} of CarKinds) {
		for (const axle of axles) {
			if (WheelRadii.has(axle.wheel)) {
				axle.size = axle.at[1] / WheelRadii.get(axle.wheel);
			}
		}
	}
}

/** The first and the last axle, meters before the middle */
export function getAxleReach({axles}: CarKind): [front: number, rear: number] {
	return [axles[0].at[2], axles[axles.length - 1].at[2]];
}

/** Is it one that goes on motorways at all (#1438) */
export const isForHighway = (kind: number): boolean => (CarKinds[kind].motorway ?? CarKinds[kind].share) > 0;

/** @param random 0..1 @returns index in `CarKinds` */
export function pickCarKind(rank: RoadRank, random: number, isMountain: boolean = false, isHighway: boolean = false): number {
	const shares = CarKinds.map(({share, mountain, motorway, from}) => (
		from > rank ? 0 : isHighway ? motorway ?? share : isMountain && mountain || share
	));
	let rest = random * shares.reduce((sum, share) => sum + share, 0);

	return Math.max(0, shares.findIndex(share => (rest -= share) < 0));
}
