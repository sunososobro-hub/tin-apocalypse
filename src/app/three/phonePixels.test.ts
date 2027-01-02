import PictureQuality, {PhoneLevels} from "./PictureQuality";
import {readFixedPixels, readPhonePixels} from "./phonePixels";
import * as Config from "~/resources/config.json";
import type {DeviceClass} from "~/app/device";

/** A phone whose card takes `card` ms at the pixels of its level, more with more pixels; a frame comes on the beat, or when the card is done */
interface Phone {
	quality: PictureQuality;
	load: {card: number; code: number; isBlind: boolean};
	run: (seconds: number) => void;
}

function phone(of: DeviceClass, card: number, {code = 8, beat = 1000 / 30, isBlind = false, setting = 'auto'} = {}): Phone {
	const kept: Record<string, string> = {};
	const storage = <Storage><unknown>{
		getItem: (key: string): string => kept[key] ?? null,
		setItem: (key: string, value: string): void => void (kept[key] = value),
		removeItem: (key: string): void => void delete kept[key]
	};
	const settings = {onChange: (_: string, listener: (v: {statusValue: string}) => void): void => listener({statusValue: setting})};
	let quality: PictureQuality = null;
	const load = {card, code, isBlind};
	const took = (): number => load.card * ((quality?.pixels ?? 1) / (quality?.level.pixels ?? 1)) ** 2;
	quality = new PictureQuality(<never>settings, storage, () => ({code: load.code, card: load.isBlind ? null : took()}), of);
	let now = 0;

	return {
		quality, load, run: (seconds: number): void => {
			for (const end = now + seconds * 1000; now < end;) {
				const gap = Math.max(beat, Math.ceil(took() / beat - 1e-9) * beat);
				now += gap;
				quality.tick(now, false, {gap, beat});
			}
		}
	};
}

const lowest = PhoneLevels.length - 1;

describe('a phone draws finer when there is time for it (#1464)', () => {
	it('stays on its level at sixty frames and gets more pixels', () => {
		const one = phone('medium', 5, {code: 12, beat: 1000 / 60});
		const before = one.quality.level;

		one.run(120);
		expect(one.quality.level).toBe(before);
		expect(one.quality.pixels).toBe((Config as any).phonePixels.medium.max);
		expect(one.quality.label).toContain('解析度 0.85');
	});

	it('goes no finer than the line of a weak one', () => {
		const one = phone('weak', 5, {code: 12, beat: 1000 / 60});

		one.run(120);
		expect(one.quality.level).toBe(PhoneLevels[lowest]);
		expect(one.quality.pixels).toBe((Config as any).phonePixels.weak.max);
	});

	it('is left as it was without time to spare', () => {
		const one = phone('weak', 28);

		one.run(300);
		expect(one.quality.pixels).toBe(one.quality.level.pixels);
	});

	it('takes the pixels back first when it gets warm, and keeps the level', () => {
		const one = phone('weak', 7, {code: 12, beat: 1000 / 60});

		one.run(120);
		expect(one.quality.pixels).toBeGreaterThan(one.quality.level.pixels);
		one.load.card = 14;
		one.run(60);
		expect(one.quality.level).toBe(PhoneLevels[lowest]);
		expect(one.quality.pixels).toBe(PhoneLevels[lowest].pixels);
	});

	it('goes up the levels as it did, what it adds is not counted', () => {
		const one = phone('weak', 12);

		one.run(300);
		expect(one.quality.level).toBe(PhoneLevels[0]);
	});

	it('without the time of the card goes by late frames', () => {
		const one = phone('medium', 5, {code: 12, beat: 1000 / 60, isBlind: true});

		one.run(120);
		expect(one.quality.pixels).toBe((Config as any).phonePixels.medium.blindMax);
	});

	it('draws what the player picks, and a computer what its level says', () => {
		const fixed = phone('medium', 5, {setting: String(lowest)});
		const computer = phone('computer', 40);

		fixed.run(120);
		computer.run(30);
		expect(fixed.quality.pixels).toBe(PhoneLevels[lowest].pixels);
		expect(computer.quality.pixels).toBe(computer.quality.level.pixels);
	});

	it('reads its numbers, and adds nothing without them', () => {
		expect(readPhonePixels({weak: {max: 0.75, room: '1', other: 2}}, 'weak')).toEqual({max: 0.75});
		expect(readPhonePixels(undefined, 'medium')).toEqual({max: 0});
		expect(readFixedPixels('?debug&pixels=0.85')).toBe(0.85);
		expect([readFixedPixels(''), readFixedPixels('?pixels=4'), readFixedPixels('?pixels=x')]).toEqual([null, null, null]);
	});
});
