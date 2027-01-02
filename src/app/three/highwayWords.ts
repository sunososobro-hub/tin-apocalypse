import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import shapeFace, {FaceShape, HighwayGlyphs} from "~/lib/scenery/highwayLetters";
import type {SignFace} from "~/lib/scenery/highwaySigns";

// Puts the words on the plates of the freeways that are near (#1440): two draws for all of them, the grounds and the letters on those

/** How much a plate shines by itself at night: lamps and headlights are thrown back by it */
export const SignGlow = 0.22;

/** A plate somebody may read */
export interface WordsPlate {
	x: number;
	y: number;
	z: number;
	/** See `HighwayStand` */
	along: [number, number, number];
	face: SignFace;
	isFront: boolean;
	/** Where the blank is on the model, meters */
	spot: {left: number; top: number; wide: number; high: number; out: number};
}

const Layers = ['ground', 'letters'] as const;
/** Meters each lies before the plate */
const Before = {ground: 0.006, letters: 0.012};

export default class HighwayWords {
	public readonly group: any = new THREE.Group();
	public glyphs: HighwayGlyphs = null;
	private readonly meshes: Record<typeof Layers[number], any>;
	private readonly shapes: Map<string, FaceShape> = new Map();
	private shown: string = '';

	/** @param night a uniform: 1 once the sun is down */
	public constructor(night: any) {
		const paint = TSL.attribute('color', 'vec3');

		const create = (layer: typeof Layers[number], offset: number): any => {
			const material = new THREE.MeshStandardNodeMaterial({
				roughness: 0.45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset
			});

			material.colorNode = TSL.vec4(paint, 1);
			material.emissiveNode = paint.mul(night).mul(SignGlow);

			const mesh = new THREE.Mesh(HighwayWords.createGeometry([0, 0, 0, 0, 0, 0, 0, 0, 0], new Array<number>(9).fill(1), new Array<number>(9).fill(1), [0, 1, 2]), material);

			mesh.name = `highway ${layer}`;
			mesh.receiveShadow = true;
			mesh.frustumCulled = false;
			mesh.visible = false;
			this.group.add(mesh);

			return mesh;
		};

		this.meshes = {ground: create('ground', -2), letters: create('letters', -4)};
	}

	private static createGeometry(position: number[], normal: number[], color: number[], index: number[]): any {
		const geometry = new THREE.BufferGeometry();

		for (const [name, values] of Object.entries({position, normal, color})) {
			geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(values), 3));
		}

		geometry.setIndex(index);

		return geometry;
	}

	public async prepare(warmup: PartmoorWarmup): Promise<void> {
		for (const layer of Layers) {
			const mesh = this.meshes[layer];

			mesh.visible = true;
			await warmup.prepare(mesh);
			mesh.visible = false;
		}
	}

	private getShape(face: SignFace): FaceShape {
		if (!this.shapes.has(face.key)) {
			this.shapes.set(face.key, shapeFace(face, this.glyphs));
		}

		return this.shapes.get(face.key);
	}

	/** Words on these plates and on no others. @param scale map units to a meter */
	public show(plates: WordsPlate[], scale: number): void {
		const now = this.glyphs ? plates.map(({x, y, z, face, isFront}) => `${face.key} ${Math.round(x)} ${Math.round(y)} ${Math.round(z)} ${isFront}`).sort().join() : '';

		if (now === this.shown) {
			return;
		}

		this.shown = now;

		for (const layer of Layers) {
			const [position, normal, color, index]: number[][] = [[], [], [], []];
			const mesh = this.meshes[layer];
			const [origin] = plates;

			for (const {x, y, z, along, face, isFront, spot} of plates) {
				const {places, colors, index: own} = this.getShape(face)[layer];
				const first = position.length / 3;
				const turn = isFront ? 1 : -1;
				const long = Math.hypot(along[0], along[2]);
				const [outX, outZ] = [-along[2] / long * turn, along[0] / long * turn];
				const out = (spot.out * turn + Before[layer]) * scale;

				own.forEach(i => index.push(first + i));
				colors.forEach(value => color.push(value));

				for (let i = 0; i < places.length; i += 2) {
					// from behind, the left of the plate is the right of the model
					const aside = (isFront ? spot.left : -spot.left - spot.wide) + places[i] / face.wide * spot.wide;
					const up = (spot.top - places[i + 1] * spot.high) * scale;

					position.push(x - origin.x + along[0] * aside * turn + outX * out, y + up, z - origin.z + along[2] * aside * turn + outZ * out);
					normal.push(outX, 0, outZ);
				}
			}

			mesh.visible = index.length > 0;

			if (index.length) {
				mesh.geometry.dispose();
				mesh.geometry = HighwayWords.createGeometry(position, normal, color, index);
				mesh.position.set(origin.x, 0, origin.z);
			}
		}
	}
}
