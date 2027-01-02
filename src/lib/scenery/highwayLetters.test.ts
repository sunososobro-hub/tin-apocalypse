import * as fs from 'fs';
import * as path from 'path';
import shapeFace, {FlatShape, HighwayGlyphs} from "./highwayLetters";
import {getPlates, getSpeedFace, getThroughFace, HighwayData, SignFace} from "./highwaySigns";

const read = (file: string): any => JSON.parse(fs.readFileSync(path.join(__dirname, '../../resources', file), 'utf8'));
const data: HighwayData = read('highways.json');
const glyphs: HighwayGlyphs = read('highwayGlyphs.json');
const all = new Map<string, SignFace>(data.signs.flatMap(sign => getPlates(data, sign).faces).map(face => [face.key, face]));
const sizeOf = ({places}: FlatShape, k: number): [number, number] => {
	const values = places.filter((_, i) => i % 2 === k);

	return [Math.min(...values), Math.max(...values)];
};

it('has every character of every sign in the country', () => {
	const texts = [...all.values()].flatMap(({words, tabs, shields}) => [...words, ...tabs].map(({text}) => text).concat(shields.map(({ref}) => ref)));

	expect(texts.length).toBeGreaterThan(1000);
	expect([...new Set(texts.join(''))].filter(character => !glyphs.glyphs[character])).toEqual([]);
});

it('keeps the words on the plate', () => {
	for (const face of [...all.values()].filter((_, i) => i % 7 === 0)) {
		const {ground, letters} = shapeFace(face, glyphs);

		for (const shape of [ground, letters].filter(({places}) => places.length)) {
			const [[left, right], [top, bottom]] = [sizeOf(shape, 0), sizeOf(shape, 1)];

			expect(left > 0 && right < face.wide && top > 0 && bottom < 1).toBe(true);
			expect(Math.max(...shape.index)).toBeLessThan(shape.places.length / 2);
		}
	}
});

it('stays light enough for two dozen plates at once', () => {
	const sizes = [...all.values()].map(face => shapeFace(face, glyphs)).map(({ground, letters}) => (ground.index.length + letters.index.length) / 3);

	expect(Math.max(...sizes)).toBeLessThan(1800);
});

it('cuts the holes out of letters', () => {
	const getArea = ({places, index}: FlatShape): number => {
		let sum = 0;

		for (let i = 0; i < index.length; i += 3) {
			const [[ax, ay], [bx, by], [cx, cy]] = [0, 1, 2].map(k => [places[index[i + k] * 2], places[index[i + k] * 2 + 1]]);

			sum += Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
		}

		return sum;
	};
	const {letters} = shapeFace(getSpeedFace(100), glyphs);

	// three digits half as wide as they are high: filled they would be 0.28
	expect(getArea(letters)).toBeLessThan(0.18);
	expect(shapeFace(getThroughFace(['3甲', ''], ['木柵', '', ''], 3), glyphs).ground.index.length).toBeGreaterThan(60);
});
