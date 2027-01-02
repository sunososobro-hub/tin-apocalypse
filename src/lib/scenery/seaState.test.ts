import {chooseSea, isSurfWanted, SeaConfig as sea} from "./seaState";

describe('which sea there is (#1293)', () => {
	it('is the one of config.json, or the one the address asks for', () => {
		expect(chooseSea('', sea)).toEqual({state: {...sea.states[sea.state], most: sea.most}, isLive: true, isLight: false});
		expect(chooseSea('?sea=big', sea).state.windSpeed).toBe(sea.states.big.windSpeed);
		expect(chooseSea('?sea=calm,light', sea)).toEqual({state: {...sea.states.calm, most: sea.most}, isLive: false, isLight: true});
		expect(chooseSea('?sea=nonsense', sea).state).toEqual(chooseSea('', sea).state);
		expect(chooseSea('?sea=off', sea)).toBeNull();
		expect(chooseSea('', {...sea, on: false})).toBeNull();
	});

	it('is the real one unless another is asked for', () => {
		const isLive = (search: string, settings = sea, isDriven = false): boolean => chooseSea(search, settings, isDriven).isLive;

		expect(['', '?sea=light', '?mode=relax&nostats=1'].map(search => isLive(search))).toEqual([true, true, true]);
		expect(['?sea=calm', '?sea=big', '?sea=big,live'].map(search => isLive(search))).toEqual([false, false, false]);
		expect(['', '?sea=live'].map(search => isLive(search, {...sea, live: false}))).toEqual([false, false]);
	});

	it('is the same every day for what measures and takes pictures', () => {
		expect(chooseSea('', sea, true)).toEqual({...chooseSea('', sea), isLive: false});
		expect(chooseSea('?sea=live', sea, true)).toEqual(chooseSea('', sea));
	});

	it('has all the numbers, and a limit one can still swim in', () => {
		for (const state of Object.values(sea.states)) {
			expect(Object.keys(state).sort()).toEqual(['fetch', 'swellFrom', 'swellHeight', 'swellPeriod', 'windFrom', 'windSpeed']);
			expect(Object.values(state).every(Number.isFinite)).toBe(true);
		}

		expect(sea.most).toBeLessThanOrEqual(5);
	});
});

describe('whether waves come ashore (#1400)', () => {
	it('is so on computers, and on phones only once they were measured', () => {
		expect(sea.surf).toMatchObject({on: true, phone: false});
		expect(isSurfWanted('', sea, false)).toBe(true);
		expect(isSurfWanted('?sea=big', sea, false)).toBe(true);
		expect(isSurfWanted('', sea, true)).toBe(false);
		expect(isSurfWanted('?surf=phone', sea, true)).toBe(true);
		expect(isSurfWanted('', {...sea, surf: {...sea.surf, phone: true}}, true)).toBe(true);
	});

	it('goes by the address too, and never without a sea', () => {
		expect(isSurfWanted('?surf=off', sea, false)).toBe(false);
		expect(isSurfWanted('?sea=off&surf=phone', sea, false)).toBe(false);
		// the waves of a phone
		expect(isSurfWanted('?sea=big,light', sea, false)).toBe(false);
		expect(isSurfWanted('', {...sea, surf: {...sea.surf, on: false}}, false)).toBe(false);
	});
});
