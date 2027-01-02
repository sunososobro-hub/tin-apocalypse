import '../../../partmoor/smooth/quality.js';
import gameHud from "~/app/gameHud";
import {device, DeviceClass, Limits} from "~/app/device";
import startRecord from "~/app/startRecord";
import SettingsContainer from "~/app/settings/SettingsContainer";
import {setTimingQuality} from "~/app/three/timing";
import {Beat, getFreeTime} from "~/app/framePace";
import {createPhonePixels, FixedPixels} from "~/app/three/phonePixels";

/** How much of the picture is drawn. Every number here can change in the middle of the game without new shaders */
export interface PictureLevel {
	name: string;
	/** Pixels along each side, of what the screen would get */
	pixels: number;
	/** The shadow maps get so much smaller along each side */
	shadowDivider: number;
	/** Frames between two pictures of the nearest shadow map; the next one takes twice as long, the farthest four times */
	shadowEvery: number;
	/** How far shadows go, of the usual distance */
	shadowReach: number;
	/** Radius over distance of the smallest thing that is drawn: grass and small things go first. 0.0015 is a pixel and a half */
	smallestThing: number;
	/** How far away houses stop being drawn with their windows and eaves, and cars get simpler, of the usual distance */
	houseReach: number;
	/** Phones only: the same for townhouses and shops with all their details, as many triangles as a street has otherwise. No nearer than doors open (25 m) */
	nearReach: number;
	/** How many of the nearest people have feet that stay put and move in every frame */
	people: number;
	/** Share of the plants in the woods */
	forest: number;
	/** Share of the blades of grass around the camera */
	grass: number;
	/** Phones only: what lies on the ground and houses in the distance go when they are so many times as high as on a computer */
	coarse: number;
	/** Phones only: how far the map is loaded, of what the device could take */
	mapReach: number;
	/** Phones only: meters from the camera to the last furniture that is drawn, seen through doors and shop windows */
	furnitureReach: number;
}

/** What only the graphics card works for: these stay one level better with a fast card and a slow processor (#598) */
const OfTheCard = ['pixels', 'shadowDivider', 'grass', 'coarse'] as const;
/**
 * What is hardly any work but for the page itself: this stays one level better with a fast processor and a slow card. How many triangles are
 * drawn does not belong here: with that left as it was, the lightest picture took the card as long as the one before (#843)
 */
const OfTheCode = ['people'] as const;

/** Milliseconds a frame takes the page itself and the graphics card, null where the browser does not tell */
export interface Load {
	code: number;
	card: number | null;
}

export type Spared = 'code' | 'card' | null;
const StorageKey = 'tiecuo-quality';

/** What earlier versions have found out is of no use any more */
function forgetOthers(key: string, storage?: Storage): string {
	try {
		const kept = storage ?? localStorage;

		Object.keys(kept).filter(name => name.startsWith(StorageKey) && name !== key).forEach(name => kept.removeItem(name));
	} catch (e) {
		// blocked: then nothing is remembered either
	}

	return key;
}

/** Which of the two need not be spared as much as the other */
export const findSpared = (load: Load): Spared => Partmoor.findSpared(load);

/** From the best to the lightest. Their names are those of the setting, in the same order */
export const PictureLevels: PictureLevel[] = [
	{name: '最高', pixels: 1, shadowDivider: 1, shadowEvery: 1, shadowReach: 1, smallestThing: 0.0015, houseReach: 1, nearReach: 1, people: 8, forest: 1, grass: 1, coarse: 1, mapReach: 1, furnitureReach: 60},
	{name: '高', pixels: 0.9, shadowDivider: 1, shadowEvery: 2, shadowReach: 0.7, smallestThing: 0.003, houseReach: 0.8, nearReach: 0.9, people: 6, forest: 0.85, grass: 0.8, coarse: 1, mapReach: 1, furnitureReach: 45},
	{name: '中', pixels: 0.75, shadowDivider: 2, shadowEvery: 2, shadowReach: 0.4, smallestThing: 0.005, houseReach: 0.55, nearReach: 0.75, people: 4, forest: 0.65, grass: 0.55, coarse: 2, mapReach: 0.85, furnitureReach: 28},
	{name: '低', pixels: 0.6, shadowDivider: 2, shadowEvery: 4, shadowReach: 0.2, smallestThing: 0.009, houseReach: 0.35, nearReach: 0.6, people: 2, forest: 0.45, grass: 0.3, coarse: 4, mapReach: 0.65, furnitureReach: 16}
];

/**
 * The same four on a phone (#598). With those of a computer the best two took a fast phone 57 ms of its graphics card and 46 ms of its processor for a
 * frame, and there are 33. What is given up is hard to see on so small a screen: scooters a few pixels high, shadows from 180 m on, every other
 * picture of the shadows, some of the pixels. The lighter two, where phones begin, are as they were
 */
export const PhoneLevels: PictureLevel[] = [
	{name: '最高', pixels: 0.85, shadowDivider: 1, shadowEvery: 2, shadowReach: 0.45, smallestThing: 0.004, houseReach: 0.7, nearReach: 0.85, people: 5, forest: 0.75, grass: 0.7, coarse: 1.5, mapReach: 1, furnitureReach: 40},
	{name: '高', pixels: 0.8, shadowDivider: 1.5, shadowEvery: 2, shadowReach: 0.42, smallestThing: 0.0045, houseReach: 0.6, nearReach: 0.8, people: 5, forest: 0.7, grass: 0.6, coarse: 2, mapReach: 0.9, furnitureReach: 34},
	...PictureLevels.slice(2)
];

export const getLevels = (of: DeviceClass): PictureLevel[] => of === 'computer' ? PictureLevels : PhoneLevels;

/** The start is slow everywhere: nothing is decided until the map has been quiet for so long, or at the latest after `StartTime`. Milliseconds */
const QuietTime = 3000;
const StartTime = 30000;
/** With the frame rate limited (#843): how often it is asked how much work a frame is, and a gap that is no frame at all. Milliseconds */
const LoadEvery = 500;
const LongestGap = 1000;

type Listener = (level: PictureLevel, index: number) => void;

/** Watches the frame rate and draws less when the graphics card cannot keep up, more when it can again. The player can fix it in the settings */
export default class PictureQuality {
	private readonly listeners: Listener[] = [];
	private readonly quality: ReturnType<typeof Partmoor.createQuality>;
	private index: number = 0;
	private readonly levels: PictureLevel[];
	/** Phones only: more pixels than the level has while there is time for them (#1464). The levels go up and down as they did */
	private readonly sharp: ReturnType<typeof createPhonePixels>;
	private current: PictureLevel;
	private spared: Spared = null;
	private startedAt: number = null;
	private busyAt: number = 0;
	private hasBegun: boolean = false;
	private load: Load = null;
	private loadAt: number = 0;
	/** Frames there was time for and that were not counted yet */
	private owed: number = 0;
	/** The level there was before sixty frames were tried (#1026), null while thirty are aimed at */
	private beforeSmooth: number = null;
	private readonly forget: () => void;

	/** @param getLoad of the last seconds: tells whether the page or the graphics card is slow */
	public constructor(
		settings: SettingsContainer, storage?: Storage, private readonly getLoad: () => Load = (): Load => ({code: 0, card: null}),
		of: DeviceClass = device
	) {
		this.levels = getLevels(of);
		this.current = this.levels[0];
		// after starts that never got into the game (#593) nothing is added either
		this.sharp = startRecord.isLight ? null : createPhonePixels(of, this.current.pixels);
		this.forget = (): void => {
			try {
				(storage ?? localStorage).removeItem(StorageKey);
			} catch (e) {
				// blocked: then nothing was remembered either
			}
		};
		this.quality = Partmoor.createQuality({
			maxLevel: this.levels.length - 1,
			start: Limits[of].firstQuality,
			storageKey: forgetOthers(StorageKey, storage),
			// a new version may be faster or slower: found out anew (#598)
			version: typeof COMMIT_SHA === 'string' ? COMMIT_SHA.slice(0, 7) : '',
			load: (): Load => this.withoutSharp(this.getLoad()),
			...(storage && {storage}),
			apply: (index, _, spared) => this.set(index, spared)
		});

		// after starts that never got into the game (#593) the setting has to wait
		if (startRecord.isLight) {
			this.quality.force(this.levels.length - 1);

			return;
		}

		settings.onChange('quality', ({statusValue}) => {
			if (statusValue === 'auto') {
				// at the start it is already deciding, with the level of last time
				if (!this.quality.auto) {
					this.quality.resumeAuto();
				}
			} else {
				// what the player picks is what is drawn
				this.sharp?.reset();
				this.quality.force(+statusValue);
				setTimingQuality(this.label);
			}
		}, true);
	}

	public get level(): PictureLevel {
		return this.current;
	}

	/** Pixels along each side that are drawn, of what the screen would get */
	public get pixels(): number {
		if (this.sharp && FixedPixels !== null) {
			return FixedPixels;
		}

		// while it is being made it already sets the first level
		return this.sharp && this.quality?.auto !== false ? this.sharp.pixels : this.current.pixels;
	}

	/** The load as it would be with the pixels of the level, so that the levels go up and down as if nothing had been added */
	private withoutSharp(load: Load): Load {
		const share = (this.current.pixels / this.pixels) ** 2;

		return share < 1 && load.card !== null ? {code: load.code, card: load.card * share} : load;
	}

	/** Its name and who chose it, for the frame meter */
	public get label(): string {
		// while it is being made it already sets the first level
		const more = {code: '，程式不減', card: '，畫面不減'}[this.spared] ?? '';

		const sharper = this.pixels > this.level.pixels ? `，解析度 ${this.pixels}` : '';

		return `${this.level.name}（${this.quality?.auto === false ? '手動' : `自動${more}`}）${sharper}`;
	}

	/** Calls at once, and again with every change. `index` 0 is the best, 3 the lightest */
	public onChange(listener: Listener): void {
		this.listeners.push(listener);
		listener(this.level, this.index);
	}

	/**
	 * Once in every frame that is drawn
	 * @param isBusy the map is still being built, which is slow on any device
	 * @param limit null when the browser alone says how often it draws. Otherwise (#843) the milliseconds since the last frame, by the clock of the browser's frames,
	 * and how many there should be
	 */
	public tick(now: number, isBusy: boolean, limit: {gap: number; beat?: number} | null = null): void {
		this.startedAt ??= now;

		if (isBusy) {
			this.busyAt = now;
		}

		this.hasBegun ||= now - this.busyAt > QuietTime || now - this.startedAt > StartTime;

		if (!this.hasBegun) {
			return;
		}

		if (!limit || limit.gap <= 0 || limit.gap > LongestGap) {
			this.owed = 0;
			this.quality.tick(now);

			return;
		}

		this.keepForSmooth(limit.beat ?? Beat);

		if (!this.load || now - this.loadAt >= LoadEvery) {
			this.load = this.getLoad();
			this.loadAt = now;
		}

		// It counts the frames that would have been drawn without the limit: the same picture for the same device as before, and a way back up
		this.owed += limit.gap / getFreeTime(limit.gap, this.withoutSharp(this.load), limit.beat);

		for (; this.owed >= 1; --this.owed) {
			this.quality.tick(now);
		}

		this.sharpen(now, limit.gap, limit.beat ?? Beat, isBusy);
	}

	private sharpen(now: number, gap: number, beat: number, isBusy: boolean): void {
		if (!this.sharp || !this.quality.auto || !this.sharp.tick(now, {gap, beat, ...this.load, skip: isBusy})) {
			return;
		}

		// the levels settle anew: a try that comes late takes back the pixels, not a level
		this.quality.resumeAuto();
		setTimingQuality(this.label);
	}

	/**
	 * What was given up to reach sixty frames is taken back when it is thirty again (#1026): sixty are tried on every phone now,
	 * and one that cannot must not be left with a poorer picture for it
	 */
	private keepForSmooth(beat: number): void {
		if (beat < Beat - 1) {
			this.beforeSmooth ??= this.index;

			return;
		}

		const before = this.beforeSmooth;
		this.beforeSmooth = null;

		if (before !== null && this.quality.auto && this.index > before) {
			this.quality.force(before);
			this.quality.resumeAuto();
			this.forget();
		}
	}

	private set(index: number, spared: Spared): void {
		this.index = index;
		this.spared = spared;

		this.current = this.mix();
		this.sharp?.setBase(this.current.pixels);
		setTimingQuality(this.label);
		// the menu of the gear says which level is in use (partmoor#152)
		gameHud.picture = this.current.name;

		for (const listener of this.listeners) {
			listener(this.level, index);
		}
	}

	/** Of the level, with what need not be spared from the one above */
	private mix(): PictureLevel {
		const level = this.levels[this.index];
		const better = this.levels[Math.max(0, this.index - 1)];

		if (!this.spared) {
			return level;
		}

		const kept: readonly (keyof PictureLevel)[] = this.spared === 'card' ? OfTheCard : OfTheCode;

		return {...level, ...Object.fromEntries(kept.map(key => [key, better[key]]))};
	}
}
