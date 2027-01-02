import {createSwim, SwimState} from '../../../partmoor/swim/swim.js';
import {createUnderwater} from '../../../partmoor/underwater/av/underwater.js';
import type {SoundGraph} from "~/app/controls/DriveSounds";
import type {Swimmer} from "~/app/controls/FreeControlsNavigator";
import type {ActionDock} from "~/app/world/story/ActionDock";
import SeaFloor, {SeaTiles} from "~/app/controls/seaFloor";
import {isSeaOpen, SeaMap} from "~/lib/scenery/sea";
import {liftSwimmer} from "~/lib/scenery/seaLift";
import {SnorkelConfig} from "~/lib/scenery/snorkel";

// Snorkelling, in the scenery, in any sea of the map (#1032, #1208). The body is partmoor's `swim` and what is heard under water its
// `underwater`; here is only where it happens and its button. Walking into the sea there, one wades, floats, and walks
// out again

const NoKeys: ReadonlySet<string> = new Set();

/** Meters in one step beyond which one was carried there, not swam */
const Jump = 5;

export class Snorkel implements Swimmer {
	private readonly body = createSwim(SnorkelConfig.swim);
	private state: SwimState = null;
	private isDiveHeld: boolean = false;
	private isRiseHeld: boolean = false;
	private last: {x: number; z: number} = null;
	/** About meters a second */
	private speed: number = 0;
	private water: ReturnType<typeof createUnderwater> = null;
	private isUnder: boolean = false;

	public constructor(
		private readonly getFloor: (x: number, z: number) => number | null,
		private readonly isOpen: (x: number, z: number) => boolean,
		/** Dry land, where walking has its say */
		private readonly isLand: (x: number, z: number) => boolean = (x, z): boolean => getFloor(x, z) >= 0,
		/** The bottom, where it is the game's to work out */
		public readonly bottom: SeaFloor = null
	) {}

	/** Meters of water over the bottom; null on land, and where one may not swim */
	private getDepth(x: number, z: number): number | null {
		const floor = this.isOpen(x, z) ? this.getFloor(x, z) : null;

		return floor !== null && floor < 0 ? -floor : null;
	}

	public get isIn(): boolean {
		return this.state !== null;
	}

	public get isAfloat(): boolean {
		return this.state?.afloat ?? false;
	}

	public get pace(): number {
		return !this.state ? 1 : this.state.afloat ? SnorkelConfig.swimPace : SnorkelConfig.wadePace;
	}

	/** Out in the water nobody goes past the edge of the place, but slides along it */
	public step(from: {x: number; z: number}, x: number, z: number): {x: number; z: number} | null {
		if (this.getDepth(x, z) !== null) {
			return {x, z};
		}

		if (!this.state?.afloat || this.isLand(x, z)) {
			return null;
		}

		return [{x, z: from.z}, {x: from.x, z}].find(at => this.getDepth(at.x, at.z) !== null) ?? {x: from.x, z: from.z};
	}

	/** `yaw` and `keys` are of the walking person: what is swum along the look, and E up, Q or Space down (#1122) */
	public update(x: number, z: number, pitch: number, seconds: number, isOnFloor: boolean,
		yaw: number = 0, keys: ReadonlySet<string> = NoKeys): number | null {
		if (this.bottom && this.getFloor(x, z) !== null) {
			this.bottom.follow(x, z);
		}

		const depth = isOnFloor ? null : this.getDepth(x, z);

		if (this.last && Math.hypot(x - this.last.x, z - this.last.z) > Jump) {
			this.body.reset();
		}

		const [dx, dz] = this.last && seconds > 0 ? [(x - this.last.x) / seconds, (z - this.last.z) / seconds] : [0, 0];
		this.speed = Math.min(4, Math.hypot(dx, dz));
		const forward = Math.max(-4, Math.min(4, dx * Math.cos(yaw) + dz * Math.sin(yaw)));
		this.last = {x, z};

		if (depth === null) {
			liftSwimmer(x, z, null, 0);

			if (this.state) {
				this.state = null;
				this.body.reset();
			}

			return null;
		}

		this.state = this.body.step({
			depth, pitch, forward,
			dive: this.isDiveHeld || keys.has('Space') || keys.has('KeyQ'),
			up: this.isRiseHeld || keys.has('KeyE')
		}, seconds);

		// `state` knows only the still sea: a wave takes nobody under or ashore (#1293)
		return this.state.eye + liftSwimmer(x, z, this.state.eye, depth);
	}

	/** Back from the garden (#1118): at the surface, whatever key was let go of meanwhile */
	public comeUp(): void {
		this.isDiveHeld = false;
		this.isRiseHeld = false;
		this.body.reset();
	}

	/** Under the water everything else is dull and the water is heard, under the same mute as the rest */
	public playSound(graph: SoundGraph | null): void {
		if (!graph) {
			return;
		}

		const under = this.state !== null && this.state.eye < 0;

		if (under) {
			this.water ??= createUnderwater({sound: graph});
		}

		this.water?.update({under, depth: under ? -this.state.eye : 0, speed: this.speed});

		if (under !== this.isUnder) {
			this.isUnder = under;
			graph.muffle(under ? 1 : 0);
		}
	}

	/** Up and down, held, while floating or under. There is no breath to tell of (#1122) */
	public showButton(dock: Pick<ActionDock, 'show'>, isWalking: boolean): void {
		const isShown = isWalking && !!this.state?.afloat;

		if (!isShown) {
			this.isDiveHeld = false;
			this.isRiseHeld = false;
		}

		// not the keys E and Space: doors have E, and the keys are heard by the walking itself
		dock.show('Rise', isShown ? '上升' : null, () => {}, false, {press: isDown => this.isRiseHeld = isDown});
		dock.show('Dive', isShown ? '下潛' : null, () => {}, false, {press: isDown => this.isDiveHeld = isDown});
	}
}

/** Null outside the scenery: walking in every other game is as it was */
export default function createSnorkel(tiles: SeaTiles, getLand: SeaMap['getLand']): Snorkel | null {
	if (!isSeaOpen()) {
		return null;
	}

	const bottom = new SeaFloor(tiles, getLand);

	return new Snorkel((x, z) => bottom.get(x, z), () => true, (x, z) => bottom.isLand(x, z), bottom);
}
