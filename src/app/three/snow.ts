import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import {If, mix, property, smoothstep} from 'three/tsl';
import {isPhone} from "~/app/three/engineChoice";
import {groundNoise, GroundPlace} from "~/app/three/groundNodes";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import {updateRock} from "~/app/three/rock";
import type SnowCover from "~/app/three/SnowCover";
import type {MarkedKind} from "~/app/three/marks/markedLand";
import UISystem from "~/app/systems/UISystem";
import {getMonth} from "~/lib/game/highGround";

// Snow on the mountains (#694, #1292). How much lies where: SnowCover.ts. What it looks like: partmoor's `snowNodes`

/** The colors are in sRGB, as all the ground is mixed. A bit darker than snow is, and with less light round the edges than partmoor's own: a white mountain would lose its shape */
const Look = {
	fresh: [0.825, 0.845, 0.875], packed: [0.64, 0.68, 0.745], tone: 0.35, soft: 0.3, relief: 1.5, windFrom: 270, north: [1, 0],
	// Not quite as blue as the shadows of partmoor: the north side of a mountain would look like ice
	shade: [0.87, 0.95, 1.06], deep: [0.62, 0.78, 1],
	// The edges of the patches, near by
	ragged: 1, raggedSize: 2.6
};
/** Where little lies it lies in patches: how large, meters, and how much of them there is */
const Patches = [[70, 0.9], [19, 0.7], [6.5, 0.5]];
const getLook = (): object => ({...Look, quality: isPhone() ? 'low' : 'high'});

/** What is smaller than a pixel fades to its average, or the slopes far away glitter */
function getPatches(amount: any, {at, pixel}: GroundPlace): any {
	const ragged = Patches.map(([size, share], i) =>
		groundNoise(at.div(size).add(i * 29 + 11)).sub(0.5).mul(share).mul(smoothstep(size * 0.3, size * 0.8, pixel).oneMinus())
	).reduce((sum, patch) => sum.add(patch));

	// Nothing where there is none, and no holes where it lies thick
	return smoothstep(0.25, 0.75, amount.add(ragged.mul(amount.min(amount.oneMinus())).mul(2.4)));
}

/** What the ground is made of, as variables: the snow is mixed into them */
export interface SnowedGround {
	/** sRGB */
	color: any;
	roughness: any;
	normal: any;
}

/** What has trodden on it (#1337): changes `on` where something did. Made by marks/imprintKit.ts, only for materials near snow and sand */
export interface GroundMarks {
	/** TSL, inside `Fn`. place: from the pivot, pixel: meters, share: how much of that kind of ground is there, 0 to 1 */
	lay(kind: MarkedKind, on: SnowedGround, place: any, pixel: any, share: any): void;
	/**
	 * Wet where the sea has just been, with what it leaves (#1400, surf.ts). water: x and y of `getSurfWater`, from the corners: a shader of the
	 * ground has hardly room for one more picture. up: the normal of the land, sand: what the ground is where the waves
	 * run, inside `If`, share: how much of it, 0 to 1. Returns how much is that now. Only once there was surf
	 */
	soak?(on: SnowedGround, place: any, water: any, up: any, sand: () => SnowedGround, share?: any): any;
}

/**
 * For one material: lays snow over its ground, inside `Fn`, and has that take the light as snow does. Call it before the first picture.
 * up: the normal of the land, wood: how much of the ground is under trees. Returns how much of it is covered
 */
export function layOnSnow(
	material: any, cover: SnowCover, marks: GroundMarks = null
): (on: SnowedGround, place: any, height: any, up: any, ground: GroundPlace, wood?: any) => any {
	const amount = property('float');
	const pixel = property('float');
	const at = property('vec2');
	const look = getLook();

	Partmoor.addSnowLight(THREE, TSL, material, {
		...look, amount, pixel, at,
		// Nothing is worked out for the ground without snow
		sparkle: amount.greaterThan(0.01).select(1, 0)
	});

	return (on, place, height, up, ground, wood) => {
		const lying = cover.getAmountNode(place, height, wood).toVar();

		amount.assign(0);

		// Nearly all of the map has none, and pays for a comparison
		If(lying.greaterThan(0), () => {
			const snow = Partmoor.snowNodes(TSL, look).surface({
				at: ground.at, amount: getPatches(lying, ground), pixel: ground.pixel, normal: up
			});

			amount.assign(snow.amount);
			pixel.assign(ground.pixel);
			at.assign(ground.at);
			on.color.assign(mix(on.color, snow.color, amount));
			on.roughness.assign(mix(on.roughness, snow.roughness, amount));
			on.normal.assign(mix(on.normal, snow.normal, amount).normalize());
			marks?.lay('snow', on, place, ground.pixel, amount);
		});

		return amount;
	};
}

/** Keeps the snow and the rock where they belong while the camera moves, and looks at the calendar */
export default function createSnow({snow, heights, pivot, camera, systemManager}: ThreeContext): ThreePart {
	return {
		update(): void {
			updateRock(pivot);

			const month = getMonth(systemManager.getSystem(UISystem).mapTime, location.search);

			if (snow.update({x: pivot.x + camera.position.x, z: pivot.y + camera.position.z}, pivot, month, performance.now())) {
				// What grew there looks again
				heights.cutVersion++;
			}
		}
	};
}
