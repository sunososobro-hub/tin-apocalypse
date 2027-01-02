import * as THREE from 'three/webgpu';
import ResourceLoader from "~/app/world/ResourceLoader";
import createSurface, {Surface} from "~/app/three/train/surfaces";
import createCastConcrete from "~/app/three/train/castConcrete";
import {Alignment} from "~/lib/scenery/trainGround";
import {layWall} from "~/lib/scenery/trainTracks";
import {layCast} from "~/lib/scenery/trainConcrete";
import {findFrame, getStationFrames, layFaces} from "~/lib/scenery/trainStations";
import type {LineData, TrainChunk} from "~/lib/scenery/train";

// What the shapes of the scenery train are drawn with (`materials` of line.json), and how the pictures lie on them

type Material = LineData['materials'][number];

function createMaterial({texture, color, opacity, roughness = 0.9}: Material & {roughness?: number}): any {
	const material = new THREE.MeshStandardNodeMaterial({color, roughness, side: THREE.DoubleSide});

	if (opacity !== undefined) {
		material.transparent = true;
		material.opacity = opacity;
		material.depthWrite = false;
	}

	if (texture) {
		const map = new THREE.Texture(ResourceLoader.get(texture) as any);
		map.colorSpace = THREE.SRGBColorSpace;
		map.wrapS = map.wrapT = THREE.RepeatWrapping;
		map.anisotropy = 4;
		map.needsUpdate = true;
		material.map = map;
		ResourceLoader.request(texture);
		ResourceLoader.onImageLoad(texture, image => {
			map.dispose();
			map.image = image;
			map.needsUpdate = true;
		});
	}

	return material;
}

/** Pictures laid on by the side a triangle faces most, `tile` meters to one */
export function layPictures(shape: Float32Array, tile: number): Float32Array {
	const uv = new Float32Array(shape.length / 3 * 2);
	const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

	for (let i = 0; i + 9 <= shape.length; i += 9) {
		a.fromArray(shape, i);
		b.fromArray(shape, i + 3).sub(a);
		c.fromArray(shape, i + 6).sub(a);
		const n = b.cross(c);
		const [u, v] = Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z)) ? [0, 2] : Math.abs(n.x) > Math.abs(n.z) ? [2, 1] : [0, 1];

		for (let k = 0; k < 3; k++) {
			uv[i / 9 * 6 + k * 2] = shape[i + k * 3 + u] / tile;
			uv[i / 9 * 6 + k * 2 + 1] = shape[i + k * 3 + v] / tile;
		}
	}

	return uv;
}

/** The material of a line of `materials`; what it shows is asked for once something is made of it */
export const createLook = (look: Material): Surface => look.lay === 'cast' ? createCastConcrete(look.tile) : look.surface ?
	createSurface(look.surface, look.color) : {material: createMaterial(look), request: (): void => undefined};

/** Answers where the picture of a material lies on a piece of a chunk */
export default function createLayer(line: LineData): (look: Material, shape: Float32Array, chunk: TrainChunk) => Float32Array {
	const alignment = new Alignment(line.path, 30);
	const frames = getStationFrames(line);

	return ({key, lay, tile = 1}, shape, {x: north, z: east, from}) =>
		key === 'parapet' ? layWall(shape, (x, z) => alignment.find(north + x, east + z)?.d ?? 0) :
			lay === 'cast' ? layCast(shape, tile, (x, z) => alignment.find(north + x, east + z)) :
			lay ? layFaces(shape, north, east, lay, tile, findFrame(frames, from + 100)) : layPictures(shape, tile);
}
