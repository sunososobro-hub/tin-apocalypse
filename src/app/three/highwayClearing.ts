import type GroundHeights from "~/app/three/GroundHeights";
import type {EdgePoint, MotorwayEdges} from "../../../mapmoor/motorways";

// Nothing grows on the shoulders of the freeways nor through their barriers (#1440)

/** Side of a cell, map units. The barrier stands within one beyond the pavement */
const Cell = 1.5;
/** Seconds without a change before the plants are told: while tiles come in there is one after the other */
const Calm = 4;
/** Map units: what changed further away was not planted yet, or too far off to be seen */
const Near = 600;
/** Numbers of cells across: more than there are in the map */
const Across = 2 ** 26;

const keyOf = (x: number, z: number): number => Math.floor(x / Cell) * Across + Math.floor(z / Cell);

export default class HighwayClearing {
	private cells: Set<number> = new Set();
	private next: Set<number> = null;
	private wait: number = 0;

	public constructor(private readonly heights: GroundHeights) {
		heights.addClearing((x, z) => this.cells.has(keyOf(x, z)));
	}

	public *fill({shoulders}: MotorwayEdges): Generator<void> {
		const cells = new Set<number>();
		const add = ([ax, , az]: EdgePoint, [bx, , bz]: EdgePoint): void => {
			const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / Cell * 1.5) || 1;

			for (let i = 0; i <= steps; i++) {
				cells.add(keyOf(ax + (bx - ax) * i / steps, az + (bz - az) * i / steps));
			}
		};

		for (const {road, edge, isBridge} of shoulders) {
			if (isBridge) {
				continue;
			}

			for (let i = 1; i < road.length; i++) {
				const rows = Math.ceil(Math.hypot(edge[i][0] - road[i][0], edge[i][2] - road[i][2]) / Cell * 1.5) || 1;

				for (let k = 0; k <= rows + 1; k++) {
					const [a, b] = [i - 1, i].map(n => road[n].map((v, j) => v + (edge[n][j] - v) * k / rows) as EdgePoint);

					add(a, b);
				}
			}

			yield;
		}

		this.next = cells;
		this.wait = Calm;
	}

	/** @param camera where plants matter */
	public update(deltaTime: number, camera: {x: number; z: number}): void {
		if (!this.next || (this.wait -= deltaTime) > 0) {
			return;
		}

		const {cells, next} = this;
		const isNear = (cell: number): boolean => Math.abs(Math.floor(cell / Across) * Cell - camera.x) < Near && Math.abs(cell % Across * Cell - camera.z) < Near;
		const hasNew = (more: Set<number>, than: Set<number>): boolean => {
			for (const cell of more) {
				if (!than.has(cell) && isNear(cell)) {
					return true;
				}
			}

			return false;
		};
		const isChanged = hasNew(next, cells) || hasNew(cells, next);

		this.cells = next;
		this.next = null;

		// everything around is planted anew: not for what lies far ahead while one drives along
		if (isChanged) {
			this.heights.cutVersion++;
		}
	}
}
