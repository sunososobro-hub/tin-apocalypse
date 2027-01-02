import type {EdgePoint, Shoulder} from "../../../mapmoor/motorways";

// The pavement beside the lanes of a freeway and the white line along it (#1440). Where they are is mapmoor's; on a bridge the pavement is part
// of the deck (`bridges.ts`), here it is the line alone

/** Triangles, three corners each, counted from `origin` */
export interface ShoulderShape {
	pavement: number[];
	paint: number[];
}

/** Meters: half the width of the white line, and how far pavement and line lie above the land */
const LineHalf = 0.1;
const PavementLift = 0.05;
const PaintLift = 0.03;
/** Meters the pavement goes over the edge of the road, short of the line there */
const Overlap = 0.2;
/** So near to the edge of the road, in meters, the line is the one the road has */
const SameEdge = 0.5;
/** Lines of so many shoulders between two looks at the time */
const Many = 20;

/** Meters between two places whose height is asked for, along the road and across it: the land is drawn in squares of 2.4 m */
const Along = 1.4;
const Across = 1.2;

interface Options {
	scale: number;
	/** How far the decks lie above what mapmoor says */
	lift: number;
	origin: {x: number; z: number};
	isNear: (x: number, z: number) => boolean;
	/** Null where it is not known yet */
	getGround: (x: number, z: number) => number | null;
}

const between = (a: EdgePoint, b: EdgePoint, t: number): EdgePoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export default function *addShoulders(shape: ShoulderShape, shoulders: Shoulder[], {scale, lift, origin, isNear, getGround}: Options): Generator<void> {
	/** A strip between two lines of two points each: as flat as they are, or as the land lies */
	const add = (into: number[], up: number, inner: EdgePoint[], outer: EdgePoint[], side: 1 | -1, isOnLand: boolean): void => {
		const long = Math.hypot(inner[1][0] - inner[0][0], inner[1][2] - inner[0][2]);
		const wide = Math.max(...[0, 1].map(i => Math.hypot(outer[i][0] - inner[i][0], outer[i][2] - inner[i][2])));
		const [rows, columns] = isOnLand ? [Math.ceil(long / scale / Along) || 1, Math.ceil(wide / scale / Across) || 1] : [1, 1];
		const corners = Array.from({length: rows + 1}, (_, i) => {
			const [a, b] = [inner, outer].map(line => between(line[0], line[1], i / rows));

			return Array.from({length: columns + 1}, (_unused, k): EdgePoint => {
				const [x, y, z] = between(a, b, k / columns);

				return [x - origin.x, (isOnLand ? getGround(x, z) ?? y : y) + up, z - origin.z];
			});
		});

		for (let i = 0; i < rows; i++) {
			for (let k = 0; k < columns; k++) {
				const [a, b, c, d] = [corners[i][k], corners[i][k + 1], corners[i + 1][k + 1], corners[i + 1][k]];

				// seen from above, whichever side it is on
				for (const point of side === 1 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) {
					into.push(...point);
				}
			}
		}
	};

	for (const [i, {road, line, edge, side, isBridge}] of shoulders.entries()) {
		for (let k = 1; k < line.length; k++) {
			if (!isNear(line[k][0], line[k][2])) {
				continue;
			}

			if (!isBridge) {
				// a little over the edge of the road, where the land would show through between them
				const inner = [k - 1, k].map((n): EdgePoint => {
					const [[x, y, z], [ex, , ez]] = [road[n], edge[n]];
					const long = Math.hypot(ex - x, ez - z);

					return long < 0.01 ? road[n] : [x - (ex - x) / long * Overlap * scale, y, z - (ez - z) / long * Overlap * scale];
				});

				add(shape.pavement, PavementLift * scale, inner, [edge[k - 1], edge[k]], side, true);
			}

			// The picture of the road has a line along its edge already, a little further in: where the edge is the same this would be a second one
			if ([k - 1, k].every(n => Math.hypot(line[n][0] - road[n][0], line[n][2] - road[n][2]) < SameEdge * scale)) {
				continue;
			}

			const rims = [-1, 1].map(out => [k - 1, k].map((n): EdgePoint => {
				const [x, y, z] = line[n];
				const [dx, dz] = [edge[n][0] - road[n][0], edge[n][2] - road[n][2]];
				const long = Math.hypot(dx, dz);

				// without a shoulder there is nothing to say which way is out
				return long < 0.01 ? [x, y, z] : [x + dx / long * LineHalf * out * scale, y, z + dz / long * LineHalf * out * scale];
			}));

			add(shape.paint, (isBridge ? lift : PavementLift * scale) + PaintLift * scale, rims[0], rims[1], side, !isBridge);
		}

		if (i % Many === Many - 1) {
			yield;
		}
	}
}
