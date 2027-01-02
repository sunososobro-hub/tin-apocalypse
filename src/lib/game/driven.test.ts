import {DAY} from "../../street/story";
import * as config from "../../resources/config.json";
import {getTrafficShare, isDriven} from "./driven";
import {RoadRank} from "./cars";
import type {GameMode} from "./mode";
import {createLane, setTrafficShare} from "./traffic";
import {applyTuning, nobodyAlive, Tuning} from "./tuning";

const Others: GameMode[] = ['zombie', 'infect', 'race', 'guess'];
const withStart = (share: number, traffic: object = {}): void => applyTuning({
	...config.tuning, start: {...config.tuning.start, hotDead: share, homeDead: share, ruralDead: share}, traffic: {...config.tuning.traffic, ...traffic}
});

afterEach(() => applyTuning());

// As the site has it: the player is the only one alive
it('runs in the scenery mode and nowhere else', () => {
	applyTuning(config.tuning);

	expect(nobodyAlive()).toBe(true);
	expect(isDriven('relax', 0)).toBe(true);
	// the saved game of another mode has come to a late day
	expect(isDriven('relax', DAY * 40)).toBe(true);
	expect(Others.map(mode => isDriven(mode, 0))).toEqual([false, false, false, false]);
});

// What StreetSystem asked itself before (#499): `storyTime >= DAY || nobodyAlive()` was a road of abandoned cars
it.each([0, 0.5, 1])('is as before in every other mode, with %s of the people dead', share => {
	withStart(share);

	for (const time of [0, 1, DAY - 1, DAY, DAY * 30]) {
		const wasBroken = time >= DAY || nobodyAlive();

		expect(Others.map(mode => isDriven(mode, time))).toEqual(Others.map(() => !wasBroken));
	}
});

it('can be turned off in config.json: then the scenery mode is as the others', () => {
	withStart(1, {relaxDriven: 0});
	expect(Tuning.traffic.relaxDriven).toBe(0);
	expect(isDriven('relax', 0)).toBe(false);

	withStart(0, {relaxDriven: 0});
	expect([isDriven('relax', 0), isDriven('relax', DAY)]).toEqual([true, false]);

	// nothing between the two: what makes no sense stays as it is built in
	withStart(1, {relaxDriven: 0.5});
	expect(Tuning.traffic.relaxDriven).toBe(1);
});

it('has fewer on a phone, and only in the scenery mode', () => {
	applyTuning(config.tuning);
	expect(getTrafficShare('relax', true)).toBe(0.4);
	expect([getTrafficShare('relax', false), ...Others.map(mode => getTrafficShare(mode, true))]).toEqual([1, 1, 1, 1, 1]);

	const count = (): number => createLane({points: [[0, 0], [0, 3200]], half: 3, oneway: true, rank: RoadRank.Street}, 1).vehicles.length;
	const all = count();

	setTrafficShare(getTrafficShare('relax', true));

	const some = count();

	setTrafficShare(1);
	expect(all).toBeGreaterThan(90);
	expect(some / all).toBeCloseTo(0.4, 1);
	expect(count()).toBe(all);
});
