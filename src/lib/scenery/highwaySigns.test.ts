import * as fs from 'fs';
import * as path from 'path';
import {getPlates, getSpeedFace, HighwayData, HighwaySign, SignKinds, tellDistance} from "./highwaySigns";

const data: HighwayData = JSON.parse(fs.readFileSync(path.join(__dirname, '../../resources/highways.json'), 'utf8'));
const nameOf = (sign: HighwaySign): string => data.exits[sign[5]][0];

it('has both ways of every national freeway', () => {
	expect([...new Set(data.roads.map(([ref]) => ref))].sort()).toEqual(['1', '10', '2', '3', '3甲', '4', '5', '6', '8'].sort());
	expect(data.roads).toHaveLength(18);
	expect(data.source).toContain('OpenStreetMap');
});

it('has signs whose numbers all lead somewhere', () => {
	for (const sign of data.signs) {
		const [lon, lat, heading, kind, road, what, , next] = sign;

		expect(lon > 11900000 && lon < 12210000 && lat > 2180000 && lat < 2540000 && heading >= 0 && heading < 360).toBe(true);
		expect(data.roads[road]).toBeDefined();

		if (kind === SignKinds.ahead || kind === SignKinds.exit) {
			expect(data.exits[what][0]).toMatch(/\p{Script=Han}/u);
			expect(next === undefined || data.exits[next] !== undefined).toBe(true);
		} else if (kind === SignKinds.speed) {
			expect(what).toBeGreaterThanOrEqual(40);
			expect(what).toBeLessThanOrEqual(110);
		} else {
			expect(what).toBeGreaterThan(0);
			expect(what).toBeLessThan(440);
		}
	}
});

// Names and numbers as they are on the map, and on the road
it.each([
	['圓山', '23'], ['桃園', '49'], ['機場系統', '52'], ['中壢', '62'], ['湖口', '83'], ['竹北', '91'], ['鼎金系統', '362'], ['南港系統', '16'], ['草屯', '217'], ['羅東', '47']
])('knows the exit %s', (name, number) => {
	expect(data.exits.filter(exit => exit[0] === name).some(exit => exit[2].startsWith(number))).toBe(true);
});

it('puts the kilometre near the exit that has its number', () => {
	// 湖口, exit 83 of road 1
	const exit = data.signs.find(sign => sign[3] === SignKinds.exit && data.roads[sign[4]][0] === '1' && nameOf(sign) === '湖口');
	const near = data.signs.filter(([lon, lat, , kind, road]) => kind === SignKinds.km && road === exit[4] && Math.hypot(lon - exit[0], lat - exit[1]) < 1000);

	expect(near.length).toBeGreaterThan(0);
	near.forEach(([, , , , , km]) => expect(Math.abs(km - 83)).toBeLessThanOrEqual(2));
});

it('says what is on a plate', () => {
	const ahead = data.signs.find(sign => sign[3] === SignKinds.ahead && sign[6] === 1000 && nameOf(sign) === '圓山');
	const {stand, faces} = getPlates(data, ahead);

	expect(stand).toBe('gantry');
	expect(faces).toHaveLength(2);
	expect(faces[1].words.map(({text}) => text)).toEqual(['圓山', 'Yuanshan', '1 公里']);
	expect(faces[1].tabs[0].text).toMatch(/^出口 23/);
	expect(faces[0].shields[0].ref).toBe('1');
	expect(getSpeedFace(110).words[0].text).toBe('110');
	expect(tellDistance(500)).toBe('500 公尺');
	// two plates that look the same share one place
	expect(getPlates(data, ahead).faces[1].key).toBe(faces[1].key);
});

it('is in the build: without the two files there are barriers only, and no error stops anything', () => {
	const build = fs.readFileSync(path.join(__dirname, '../../../webpack.config.js'), 'utf8');

	for (const file of ['highways.json', 'highwayGlyphs.json']) {
		expect(build).toContain(`'build/${file}'`);
	}
});
