// What stands on a motorway, or drives there, and is not of its traffic: where along the road it is (#1438). For the traffic on
// lanes and for the one without (#1439). Pure numbers
import {Footprint, isSameWay} from './footprint';
import type {Level} from './laneTraffic';
import type {Lane, Vehicle} from './traffic';

export type Box = [minX: number, minZ: number, maxX: number, maxZ: number];

/** A piece of road, with the box it lies within. Map units */
export interface BoxedLane extends Lane {
	box: Box;
}

/** In the way on a piece of road */
export interface Obstacle {
	/** Meters along it, and to the right of its middle */
	s: number;
	aside: number;
	/** Half of it along the road and half across, meters */
	long: number;
	wide: number;
	/** m/s along the road */
	speed: number;
}

/** On one piece of road */
export interface Obstacles {
	persons: Obstacle[];
	others: Obstacle[];
}

export const getWay = ([ax, az]: [number, number], [bx, bz]: [number, number]): [number, number] => {
	const length = Math.hypot(bx - ax, bz - az) || 1;

	return [(bx - ax) / length, (bz - az) / length];
};

export function getBox(points: [number, number][]): Box {
	const [xs, zs] = [points.map(([x]) => x), points.map(([, z]) => z)];

	return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

export const isInBox = ([minX, minZ, maxX, maxZ]: Box, x: number, z: number, margin: number): boolean => (
	x > minX - margin && z > minZ - margin && x < maxX + margin && z < maxZ + margin
);

/**
 * The nearest place of a line to a point, map units: how far along, how far to the right, how far off, and which way the line goes there.
 * Asked for everybody around in every frame: nothing is made on the way
 */
export function project(points: [number, number][], x: number, z: number): {along: number; aside: number; off: number; dx: number; dz: number} {
	let [nearest, before, at, along] = [Infinity, 0, 1, 0];

	for (let i = 1, sum = 0; i < points.length; i++) {
		const ax = points[i - 1][0];
		const az = points[i - 1][1];
		const wx = points[i][0] - ax;
		const wz = points[i][1] - az;
		const square = wx * wx + wz * wz;

		if (square > 0) {
			const length = Math.sqrt(square);
			const t = Math.max(0, Math.min(1, ((x - ax) * wx + (z - az) * wz) / square));
			const ox = ax + wx * t - x;
			const oz = az + wz * t - z;
			const off = ox * ox + oz * oz;

			if (off < nearest) {
				nearest = off;
				at = i;
				before = sum;
				along = length * t;
			}

			sum += length;
		}
	}

	const [ax, az] = points[at - 1];
	const [dx, dz] = getWay(points[at - 1], points[at]);

	return {along: before + along, aside: (z - az) * dx - (x - ax) * dz, off: Math.sqrt(nearest), dx, dz};
}

/** What is of no traffic, on which piece of road it is and where. What keeps to lanes of its own does not come here (#1439) */
export default class RoadObstacles<Piece extends BoxedLane> {
	/** Where everybody was in the last frame, for how fast they go */
	private seen: Map<Vehicle, {x: number; z: number}> = new Map();

	public find(
		pieces: readonly Piece[], seconds: number, scale: number, isOnFoot: boolean, getLevel: (isBridge: boolean) => Level
	): Map<Piece, Obstacles> {
		const found = new Map<Piece, Obstacles>();
		const seen: RoadObstacles<Piece>['seen'] = new Map();

		for (const isBridge of [false, true]) {
			const stretches = pieces.filter(({road}) => !!road.isBridge === isBridge);

			if (stretches.length === 0) {
				continue;
			}

			const {person, others} = getLevel(isBridge);
			const add = (x: number, z: number, body: Footprint | null, moved: [number, number]): void => {
				for (const stretch of stretches) {
					const margin = stretch.road.half + 3 * scale;

					if (!isInBox(stretch.box, x, z, margin)) {
						continue;
					}

					const {along, aside, off, dx, dz} = project(stretch.road.points, x, z);

					// beside its end it is on the next one
					if (off > margin || off > Math.abs(aside) + scale) {
						continue;
					}

					const heading = Math.atan2(dx, dz);

					// what drives the other way or across is on a road of its own
					if (body && !isSameWay(body, {...body, heading}) && Math.hypot(...moved) > 1) {
						continue;
					}

					const [cos, sin] = body ? [Math.abs(Math.cos(body.heading - heading)), Math.abs(Math.sin(body.heading - heading))] : [1, 0];

					if (!found.has(stretch)) {
						found.set(stretch, {persons: [], others: []});
					}

					found.get(stretch)[body ? 'others' : 'persons'].push({
						s: along / scale, aside: aside / scale,
						long: body ? (body.length * cos + body.width * sin) / 2 : 0,
						wide: body ? (body.length * sin + body.width * cos) / 2 : 0,
						speed: Math.max(0, moved[0] * dx + moved[1] * dz)
					});
				}
			};

			// whoever drives is one of the others
			if (person && isOnFoot) {
				add(person.x, person.z, null, [0, 0]);
			}

			for (const other of others) {
				if (!other.vehicle.route) {
					const last = this.seen.get(other.vehicle);

					seen.set(other.vehicle, {x: other.x, z: other.z});
					add(other.x, other.z, other, last && seconds > 0 ? [(other.x - last.x) / scale / seconds, (other.z - last.z) / scale / seconds] : [0, 0]);
				}
			}
		}

		this.seen = seen;

		return found;
	}
}
