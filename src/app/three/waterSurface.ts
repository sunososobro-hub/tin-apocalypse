import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import '../../../partmoor/water.js';
import {getWaterExtras} from "~/app/three/waterExtras";
import type {WaterBank} from "~/app/three/waterBank";
import type {SkyUniforms} from "~/app/three/parts";

// How water looks is partmoor's (`clearWaterNodes`, #1086): here only what the map knows is handed to it
const {attribute, cameraPosition, Discard, float, mix, positionWorld, select, varying, vec2, vec3} = TSL;

/** Height of the far bank in the mirrored sky, 0 to 1: none out at sea */
const BankHeight = 0.1;
/** Rivers of Taiwan carry silt: greyer and greener than the clear water of partmoor. In sRGB */
const Look = {shallow: '#59695a', middle: '#26474a', deep: '#152f3a', foam: '#c9d2cf', strands: 0.7};

/** Side of the picture of ripples, pixels */
const PictureSize = 256;

export interface Water {
	/** In sRGB */
	color: any;
	roughness: any;
	normal: any;
	/** The mirrored sky, linear */
	light: any;
	/** Less than 1 where the bed is seen through it: only for waves that come ashore */
	opacity?: any;
}

/** The ripples that `getWaterSurface` reads: worked out, not loaded */
export function createWaterPicture(): any {
	const picture = new THREE.DataTexture(Partmoor.rippleNoise(PictureSize), PictureSize, PictureSize, THREE.RGBAFormat);

	picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
	picture.magFilter = THREE.LinearFilter;
	picture.minFilter = THREE.LinearMipmapLinearFilter;
	picture.generateMipmaps = true;
	picture.anisotropy = 4;
	picture.needsUpdate = true;

	return picture;
}

let nodes: ReturnType<typeof Partmoor.clearWaterNodes>;

const draw = (input: any, look: any, hasExtras: boolean = false): Water => {
	nodes ??= Partmoor.clearWaterNodes(TSL);

	const extras = hasExtras ? getWaterExtras(nodes) : null;

	return nodes.surface({...input, ...extras?.input, toEye: cameraPosition.sub(positionWorld), clip: false}, {...Look, ...extras?.look, ...look});
};

/** `getWaterSurface` far from any shore, where nothing flows: goes on without a seam where that ends. The land draws it, before anything it could mirror */
export function getOpenSea(picture: any, at: any, time: any, strength: any, sky: SkyUniforms): Water {
	return draw({picture, at, time, strength, sky}, {bank: 0});
}

/** The sea near the camera, which rises (#1293). `waves`: of partmoor's `createSeaWaves`, `shore`: meters to the land */
export function getSeaSurface(picture: any, at: any, time: any, strength: any, sky: SkyUniforms, shore: any, waves: any): Water {
	return draw({picture, at, time, strength, sky, shore, waves}, {bank: 0}, true);
}

/** Water with a shape of its own, which is not the map's (#1194). `shore`: meters to its edge, `flow`: the way it runs */
export function getStream(picture: any, at: any, time: any, strength: any, sky: SkyUniforms, shore: any, flow: any): Water {
	return draw({picture, at, time, strength, sky, shore, flow}, {bank: BankHeight}, true);
}

/**
 * All water of the map: rivers with their current and their bank (#1085), ponds and the sea.
 * `isSea` (0 or 1): the sea has its coast of its own (#780), no bank is drawn there
 */
export function getWaterSurface(
	picture: any, at: any, distance: any, time: any, strength: any, bank: WaterBank, isSea: any, up: any, sky: SkyUniforms
): Water {
	// Bytes, 128 for 0: see packGround. xy the way it runs, z how steeply
	const flow = varying(attribute('flow', 'vec4').mul(255).sub(128).div(127)).toVar();
	const shore = mix(bank.line, distance, isSea).toVar();
	const water = draw(
		{picture, at, time, strength, sky, shore, flow: vec2(flow.x, flow.y), slope: flow.z},
		{bank: mix(float(BankHeight), 0, isSea)},
		true
	);
	const isLand = shore.lessThan(0).toVar();

	Discard(isLand.and(isSea.greaterThan(0.5).or(bank.cover.lessThan(0.5))));

	return {
		color: select(isLand, bank.color, mix(water.color, bank.bed, bank.bare)),
		roughness: select(isLand, bank.roughness, mix(water.roughness, 0.7, bank.bare)),
		normal: select(isLand, up, water.normal),
		light: select(isLand, vec3(0), water.light.mul(bank.bare.oneMinus()))
	};
}
