import * as THREE from 'three/webgpu';
import {exp, float, Fn, If, max, renderGroup, smoothstep, texture, uniform, vec2} from 'three/tsl';
import {canSurf, getSurfRoom} from "~/app/three/surfPlace";
import {FieldSide, FieldStep} from "~/lib/scenery/seaField";

// How much water the waves of the sea have below them (#1293), for everything that has to agree about it: the sheet of waves
// (seaWaves.ts), the sea of the tiles, which makes room for it, and the ground, which lies close under the still sea and goes
// down. It goes by the way to the land, not by a survey: 0 along the shore, and 0 again far out, where the waves end. What is
// here twice is once for the shaders and once for the processor. Meters, x and z from the pivot

/** From here the waves get lower, and there they end */
const Fade = [600, 1050];
/** Meters from the camera to the last of the waves */
export const WaveReach = Fade[1];
/** More depth than this makes no difference for any sea */
const Deepest = 14;
/** With less depth than this the sea of the tiles is there as well: the waves are low enough not to show it */
export const WavesFrom = 0.12;
/** The ground is drawn in squares; this many of them are kept between the waves and the land */
const SquaresAside = 3;
/** Of those so many on the side of the land, which keep the shape they had */
const SquaresAshore = 1.5;
/** At least the smallest square. They grow with the distance, and much so at `Coarse`: see `ringGrid.ts` */
const LeastSquare = 2.4;
const SquareGrowth = 0.034;
const Coarse = [380, 490];
const CoarseMore = 22;

/** From here on they get slowly lower, whatever sea it is: a low one loses nothing to less depth until there is hardly any, and ended in a ring */
const WaneFrom = 250;

const empty = new THREE.DataTexture(new Uint8Array(FieldSide ** 2), FieldSide, FieldSide, THREE.RedFormat);

empty.magFilter = empty.minFilter = THREE.LinearFilter;
empty.needsUpdate = true;

export const SeaDepth = {
	/** Of `SeaField`: x in rows */
	picture: empty,
	/** Where its first cell begins, x and z from the pivot, and how long it is */
	corner: uniform(new THREE.Vector2()).setGroup(renderGroup),
	size: uniform(1).setGroup(renderGroup),
	/** 0 to 1: how much of the waves there is at all */
	share: uniform(0).setGroup(renderGroup)
};

/** Meters to the land */
export const getLandDistance = (xz: any): any => {
	const at = xz.sub(SeaDepth.corner).div(SeaDepth.size);

	return texture(SeaDepth.picture, vec2(at.y, at.x)).level(0).r.mul(255 * FieldStep);
};

const getDepth = (shore: any, away: any): any => {
	const out = max(shore, 0);

	return out.mul(0.12).add(exp(out.div(-4)).oneMinus().mul(1.5)).min(Deepest).mul(smoothstep(Fade[0], Fade[1], away).oneMinus());
};

const getAside = (away: any): any => away.mul(SquareGrowth).max(LeastSquare).add(smoothstep(Coarse[0], Coarse[1], away).mul(CoarseMore)).mul(SquaresAside);

/** Of the water the waves go by */
export const getWaveDepth = (xz: any, camera: any): any => {
	const away = xz.distance(camera).toVar();

	return getDepth(getLandDistance(xz).sub(getAside(away)), away).mul(SeaDepth.share);
};

/** Meters to where the waves end, as if there was a wall, for partmoor's `shore`: over its `width` they die out */
export const getWayOut = (xz: any, camera: any, width: number): any => xz.distance(camera).sub(WaveReach).mul(-width / (WaveReach - WaneFrom));

/** How far a corner of the ground has to go down. `square`: the size of its squares */
export const getSeaRoom = (xz: any, camera: any, square: any): any => {
	const room = getWaveRoom(xz, camera, square);

	// where the waves come ashore it goes down from the water's edge (#1400)
	return canSurf() ? getSurfRoom(xz, room) : room;
};

const getWaveRoom = (xz: any, camera: any, square: any): any => Fn(() => {
	const room = float(0).toVar();

	// inland nothing is read
	If(SeaDepth.share.greaterThan(0), () => {
		const aside = square.mul(SquaresAshore);

		room.assign(getDepth(getLandDistance(xz).sub(aside), xz.distance(camera).sub(aside)).mul(SeaDepth.share));
	});

	return room;
})();

/** The same as `getWaveDepth` for one who is at the camera. `shore`: meters to the land */
export function readWaveDepth(shore: number, share: number): number {
	const out = Math.max(0, shore - LeastSquare * SquaresAside);

	return Math.min(Deepest, out * 0.12 + (1 - Math.exp(-out / 4)) * 1.5) * share;
}
