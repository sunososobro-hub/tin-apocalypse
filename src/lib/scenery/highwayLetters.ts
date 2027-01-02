import Earcut from "earcut";
import type {SignFace} from "~/lib/scenery/highwaySigns";

// The words on the signs of the freeways (#1440) as flat shapes: outlines of a font, as on the signs of the shops. `highwayGlyphs.json` is made
// by tools/highways/glyphs.py. No DOM and no three.js here

export interface HighwayGlyphs {
	font: string;
	/** Units of the height of a line */
	em: number;
	/** How wide a character is, then its polygons: rings of x, y, ..., the first around it, the others holes */
	glyphs: Record<string, [wide: number, ...polygons: number[][][]]>;
}

/** Flat triangles. Places are in parts of the height of the plate: x from its left, y from its top */
export interface FlatShape {
	places: number[];
	/** Linear RGB for each place */
	colors: number[];
	index: number[];
}

/** What lies on a plate: first the yellow and white grounds, then the letters on them */
export interface FaceShape {
	ground: FlatShape;
	letters: FlatShape;
}

/** Linear */
const White = [0.83, 0.85, 0.82];
const Black = [0.008, 0.009, 0.01];
const Yellow = [0.87, 0.5, 0.02];
const ArrowShape = [[0, -0.5], [0.34, -0.1], [0.2, -0.02], [0.1, -0.15], [0.1, 0.5], [-0.1, 0.5], [-0.1, -0.15], [-0.2, -0.02], [-0.34, -0.1]];
/** The plum blossom of a national road: five petals around the middle, in parts of its height */
const [PetalOut, PetalRadius] = [0.26, 0.245];
const BlossomCorners = 40;

const createShape = (): FlatShape => ({places: [], colors: [], index: []});

function addPolygon(shape: FlatShape, rings: number[][], color: number[]): void {
	const places = rings.flat();
	const holes = rings.slice(0, -1).reduce<number[]>((all, ring) => [...all, (all[all.length - 1] ?? 0) + ring.length / 2], []);
	const first = shape.places.length / 2;

	for (const i of Earcut(places, holes)) {
		shape.index.push(first + i);
	}

	for (let i = 0; i < places.length; i += 2) {
		shape.places.push(places[i], places[i + 1]);
		shape.colors.push(...color);
	}
}

const getBlossom = (x: number, y: number, size: number): number[] => Array.from({length: BlossomCorners}, (_, i) => {
	const turn = i / BlossomCorners * Math.PI * 2;
	let far = PetalOut;

	for (let k = 0; k < 5; k++) {
		const aside = turn - Math.PI * (2 * k / 5 - 0.5);
		const rest = PetalRadius ** 2 - (PetalOut * Math.sin(aside)) ** 2;

		far = rest > 0 ? Math.max(far, PetalOut * Math.cos(aside) + Math.sqrt(rest)) : far;
	}

	return [x + Math.cos(turn) * far * size, y + Math.sin(turn) * far * size];
}).flat();

/** Words with the middle of their line at y. They get narrower where they would be wider than `most` */
function addWords(shape: FlatShape, {em, glyphs}: HighwayGlyphs, text: string, x: number, y: number, size: number, align: string, most: number, color: number[]): void {
	const known = [...text].map(character => glyphs[character] ?? glyphs[' ']);
	const wide = known.reduce((sum, [one]) => sum + one, 0) / em * size;
	const squeeze = Math.min(1, most / wide);
	let at = x - wide * squeeze * (align === 'left' ? 0 : align === 'center' ? 0.5 : 1);

	for (const [one, ...polygons] of known) {
		for (const rings of polygons) {
			addPolygon(shape, rings.map(ring => ring.map((v, i) => i % 2 ? y - v / em * size : at + v / em * size * squeeze)), color);
		}

		at += one / em * size * squeeze;
	}
}

const isDark = (color: string | undefined): boolean => color !== undefined;

export default function shapeFace(face: SignFace, glyphs: HighwayGlyphs): FaceShape {
	const [ground, letters] = [createShape(), createShape()];

	for (const {x, y, wide, high, text} of face.tabs) {
		addPolygon(ground, [[x, y, x + wide, y, x + wide, y + high, x, y + high]], Yellow);
		addWords(letters, glyphs, text, x + wide / 2, y + high / 2, high * 0.76, 'center', wide - 0.05, Black);
	}

	for (const {text, x, y, size, align, wide, color} of face.words) {
		addWords(letters, glyphs, text, x, y, size, align, wide, isDark(color) ? Black : White);
	}

	for (const {x, y, size, ref} of face.shields) {
		addPolygon(ground, [getBlossom(x, y, size)], White);
		addWords(letters, glyphs, ref, x, y, size * (ref.length > 1 ? 0.4 : 0.56), 'center', size * 0.62, Black);
	}

	for (const {x, y, size, turn} of face.arrows) {
		const [sin, cos] = [Math.sin(turn * Math.PI / 180), Math.cos(turn * Math.PI / 180)];

		addPolygon(letters, [ArrowShape.flatMap(([px, py]) => [x + (px * cos - py * sin) * size, y + (px * sin + py * cos) * size])], White);
	}

	return {ground, letters};
}
