import '~/street/partmoor/sound.js';
import {createStreetSounds, grabSounds, gunSounds, reloadSounds} from '~/street/sounds.js';
import TerrainHeightProvider from "~/app/terrain/TerrainHeightProvider";
import ModelLibrary from "~/app/world/ModelLibrary";
import WalkCollision from "~/app/controls/WalkCollision";
import {CrouchStepLoudness} from "./crouch";
import {RunSpeed, WalkSpeed} from "./walkSpeed";
import {createBreathing, getBreathLoudness, Strain} from "~/lib/game/breathing";
import {HearRange, VoiceCall} from "~/lib/game/deadVoices";
import MathUtils from "~/lib/math/MathUtils";
import {getNearestWater, getRiverVolume} from "~/lib/game/riverSound";
import type {SoundGraph} from "./DriveSounds";
import {createAmbience, SeaRange} from "~/lib/game/ambience";
import {pressed} from '~/app/playStats';

// Footsteps and wind for the walking person. Same sounds as /street/

/** A longer move in one frame is a jump to another place, not a walk, in meters */
const MaxStep = 5;
/** Water around the player is looked for this often, seconds */
const RiverLookPeriod = 0.5;
/** Water no higher than this is the sea or a river's mouth, which do not babble */
const SeaHeight = 0.5;
/** So long after a wave was heard coming ashore none is played by chance, seconds */
const WaveMemory = 60;
/** How much of the river is heard under a roof */
const IndoorRiver = 0.3;

export default class WalkSounds {
	private readonly sounds = createStreetSounds((path: string) => ModelLibrary.loadRemote(path));
	private readonly button: HTMLButtonElement = document.createElement('button');
	private last: {x: number; z: number} = null;
	private indoors: boolean = false;
	private rounds: number = 0;
	private riverWait: number = 0;
	private riverVolume: number = 0;
	private isBySea: boolean = false;
	private readonly ambience = createAmbience();
	/** Seconds since one was seen and heard, see `wave` */
	private sinceWave: number = Infinity;
	private readonly breathing = createBreathing();
	/** What weighs on the player besides running; null for one who breathes no more */
	private strain: Strain = {chased: false, hurt: false, tired: false, low: false};

	public constructor(
		/** Where the person is: the camera may be behind them */
		private readonly getPosition: () => {x: number; z: number},
		private readonly collision: WalkCollision,
		private readonly terrainHeightProvider: TerrainHeightProvider
	) {
		this.button.style.cssText = 'position:fixed;z-index:10;' +
			'padding:8px 16px;border:0;border-radius:8px;background:rgba(0,0,0,.6);color:#fff;font-size:14px;';
		// its place is in SurvivalDash.scss, clear of the panels
		this.button.className = 'walk-mute';
		this.button.dataset.stat = 'mute';
		this.button.hidden = true;
		this.button.addEventListener('click', () => {
			this.button.blur();
			this.toggle();
		});
		document.body.appendChild(this.button);
		this.updateLabel();

		document.addEventListener('keydown', (e: KeyboardEvent) => {
			const isTyping = document.activeElement instanceof HTMLInputElement;
			// the dead have the island map on M (#1260): their sound is turned in the gear's menu
			const isDead = document.documentElement.classList.contains('is-infect');

			if (e.code === 'KeyM' && !isDead && !this.button.hidden && !isTyping && !e.repeat && !e.ctrlKey && !e.metaKey) {
				pressed('mute');
				this.toggle();
			}
		});
	}

	/** Where other sounds of the game plug in, under the same volume and mute */
	public get graph(): SoundGraph {
		return this.sounds.graph;
	}

	private toggle(): void {
		this.sounds.toggle();
		this.updateLabel();
	}

	private updateLabel(): void {
		this.button.textContent = this.sounds.quiet ? '開聲音' : '靜音';
		// a computer's screen shows a round button with a speaker instead of the words (SurvivalDash.scss)
		this.button.title = this.button.textContent;
		this.button.setAttribute('aria-pressed', String(this.sounds.quiet));
	}

	/** The sounds of a blow, at the player's own hands */
	public fight(names: string[]): void {
		for (const name of names) {
			const gun = gunSounds(name, this.indoors);

			if (gun?.indoor) {
				this.sounds.cue(gun.indoor);
			} else {
				this.sounds.fight(name);
			}

			if (gun) {
				setTimeout(() => this.sounds.cue('casing_ring'), gun.casing * 1000);
			}
		}
	}

	public cue(name: string): void {
		this.sounds.cue(name);
	}

	private heardAt: number = 0;

	/** One round of a burst; every third case is heard on the ground, all of them would be a rattle */
	public burst(hit: 'head' | 'body' | null): void {
		// at the MG3's rate (#842) only every other shot is played: more of them would pile up on a phone
		const now = performance.now();
		const isHeard = now - this.heardAt > 70;
		this.heardAt = isHeard ? now : this.heardAt;
		this.sounds.burst(hit, isHeard);

		if (this.rounds++ % 3 === 0) {
			setTimeout(() => this.sounds.cue('casing_ring'), 550);
		}
	}

	/** A magazine being changed, over as long as it takes */
	public reload(seconds: number): void {
		for (const [after, name] of reloadSounds(seconds) as [number, string][]) {
			setTimeout(() => name === 'load' ? this.sounds.fight(name) : this.sounds.cue(name), after * 1000);
		}
	}

	/** One of the dead takes hold */
	public grabbed(): void {
		const {fight, cue} = grabSounds();
		this.sounds.fight(fight);
		this.sounds.cue(cue);
	}

	/** The rifle is loaded and cocked as it comes into the hands */
	public cock(): void {
		setTimeout(() => this.sounds.cue('rifle_cock'), 350);
	}

	/**
	 * What the dead are heard doing this frame
	 * @param me place in map units, `yaw` as the walking camera has it
	 * @param scale map units per metre
	 */
	public voices(calls: VoiceCall[], me: {x: number; z: number; yaw: number}, scale: number): void {
		this.sounds.ear(me.x / scale, me.z / scale, Math.cos(me.yaw), Math.sin(me.yaw));

		for (const {name, x, z, volume} of calls) {
			if (Math.hypot(x - me.x, z - me.z) <= HearRange * scale) {
				this.sounds.voice(name, {x: x / scale, z: z / scale}, volume);
			}
		}
	}

	/** A wave that comes ashore somewhere around (#1400). From then on none is heard that nobody sees */
	public wave(at: {x: number; z: number}, loud: number, me: {x: number; z: number; yaw: number}): void {
		const scale = MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(me.x, me.z).lat);

		this.sinceWave = 0;

		if (!this.indoors) {
			this.sounds.ear(me.x / scale, me.z / scale, Math.cos(me.yaw), Math.sin(me.yaw));
			this.sounds.voice('wave_slap', {x: at.x / scale, z: at.z / scale}, loud);
		}
	}

	public setStrain(strain: Strain): void {
		this.strain = strain;
	}

	/** A door that makes a noise, right in front of the player: one of DOORS in sounds.js */
	public door(name: string): void {
		this.sounds.door(name);
	}

	public update(deltaTime: number, isWalking: boolean, isFootfall: boolean, isCrouching: boolean, isRiding: boolean,
		/** 0 through the eyes, 1 behind the shoulder */
		view: number): void {
		const {x, z} = this.getPosition();

		if (!isWalking) {
			if (this.last) {
				this.sounds.stop();
				this.button.hidden = true;
				this.last = null;
			}

			return;
		}

		const moved = this.last ? Math.hypot(x - this.last.x, z - this.last.z) : 0;
		const ground = this.terrainHeightProvider.getHeightGlobalInterpolated(x, z, true);
		const isIndoors = ground !== null && this.collision.isIndoors(x, z, ground);

		this.button.hidden = false;
		this.last = {x, z};
		this.indoors = isIndoors;
		this.sounds.update(deltaTime, moved < MaxStep ? moved : 0, isIndoors ? 'tile' : 'road', isIndoors, isFootfall,
			isCrouching ? CrouchStepLoudness : 1);
		this.updateRiver(deltaTime, x, z, isIndoors);
		const around = !isIndoors && this.ambience(deltaTime, this.isBySea);

		this.sinceWave += deltaTime;

		if (around && (around !== 'wave_slap' || this.sinceWave > WaveMemory)) {
			this.sounds.cue(around);
		}

		const speed = deltaTime > 0 && moved < MaxStep && !isRiding ? moved / deltaTime : 0;
		const breath = this.strain && this.breathing.update(deltaTime,
			MathUtils.clamp((speed - WalkSpeed) / (RunSpeed - WalkSpeed), 0, 1), this.strain);

		if (breath) {
			this.sounds.breathe(breath.volume * getBreathLoudness(view), breath.rate);
		}
	}

	/** Running water is heard louder the nearer it is (#570) */
	private updateRiver(deltaTime: number, x: number, z: number, isIndoors: boolean): void {
		this.riverWait -= deltaTime;

		if (this.riverWait <= 0) {
			const scale = MathUtils.getMercatorScaleFactor(MathUtils.meters2degrees(x, z).lat);

			this.riverWait = RiverLookPeriod;
			this.riverVolume = getRiverVolume(getNearestWater(
				(px, pz) => this.collision.isWet(px, pz) &&
					this.terrainHeightProvider.getHeightGlobalInterpolated(px, pz, true) > SeaHeight,
				x, z, scale
			));
			// the other water, low as the sea is (#781)
			const sea = getNearestWater(
				(px, pz) => this.collision.isWet(px, pz) &&
					this.terrainHeightProvider.getHeightGlobalInterpolated(px, pz, true) <= SeaHeight,
				x, z, scale
			);
			this.isBySea = sea !== null && sea <= SeaRange;
		}

		this.sounds.river(isIndoors ? this.riverVolume * IndoorRiver : this.riverVolume);
	}
}
