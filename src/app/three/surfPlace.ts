import * as THREE from 'three/webgpu';
import {float, floor, Fn, If, mix, mod, renderGroup, select, smoothstep, texture, uniform, vec2, vec3} from 'three/tsl';
import {ShoreCell, ShoreLand, ShoreSquares} from "~/lib/scenery/shoreLand";
import {isPhone, isWebGLForced} from "~/app/three/engineChoice";
import {isSurfWanted, SeaConfig} from "~/lib/scenery/seaState";

// Where the waves come ashore (#1400), for all that has to agree about it: the sheet of water (surf.ts), the sea of the tiles, which ends
// there, and the ground with the sand on it, which goes down below it. Meters, x and z from the pivot. The land itself: shoreLand.ts

/** Meters from the middle up to which there is nothing but surf and from which there is none. The surf itself is worked out up to 31 m (partmoor's `surf`) */
const Reach = [33, 50];
const Corners = ShoreSquares + 1;

const empty = new THREE.DataTexture(new Uint16Array(Corners ** 2 * 4), Corners, Corners, THREE.RGBAFormat, THREE.HalfFloatType);

empty.magFilter = empty.minFilter = THREE.LinearFilter;
empty.needsUpdate = true;

export const SurfPlace = {
	/** Of `ShoreLand`: how far the ground goes down, how deep the still water is (below 0 on land), how much surf there may be, how much lower than it runs the water is drawn. x in rows */
	picture: empty,
	/** Its first corner, x and z from the pivot */
	corner: uniform(new THREE.Vector2()).setGroup(renderGroup),
	middle: uniform(new THREE.Vector2()).setGroup(renderGroup),
	/** 0 to 1: how much of it all there is */
	amount: uniform(0).setGroup(renderGroup)
};

let isPossible: boolean = null;

/** Whether there ever is any on this device. Where not, no shader knows of it */
export const canSurf = (): boolean => isPossible ??= 'gpu' in navigator && !isWebGLForced(location.search) &&
	isSurfWanted(location.search, SeaConfig, isPhone(), navigator.webdriver);

export function fillSurfPicture({ground, beach, room, share}: ShoreLand): void {
	const {data} = SurfPlace.picture.image;
	const half = THREE.DataUtils.toHalfFloat;

	for (let i = 0; i < ground.length; i++) {
		data[i * 4] = half(room[i]);
		data[i * 4 + 1] = half(-beach[i]);
		data[i * 4 + 2] = half(share[i]);
		data[i * 4 + 3] = half(beach[i] - ground[i]);
	}

	SurfPlace.picture.needsUpdate = true;
}

/** See `picture` */
const readCorner = (xz: any): any => {
	const at = xz.sub(SurfPlace.corner).div(ShoreCell).add(0.5).div(Corners);

	return texture(SurfPlace.picture, vec2(at.y, at.x)).level(0);
};

const getAround = (xz: any): any => smoothstep(Reach[0], Reach[1], xz.distance(SurfPlace.middle)).oneMinus().mul(SurfPlace.amount);

/** 0 to 1: how much of the water at a place is the surf's */
export const getSurfShare = (xz: any): any => Fn(() => {
	const share = float(0).toVar();

	// far from the sea nothing is read
	If(SurfPlace.amount.greaterThan(0), () => {
		const around = getAround(xz).toVar();

		If(around.greaterThan(0), () => {
			share.assign(around.mul(readCorner(xz).z));
		});
	});

	return share;
})();

/** x: depth of the still water, below 0 on land; y: `getSurfShare`; z: how much lower it is drawn */
export const getSurfWater = (xz: any): any => Fn(() => {
	const corner = readCorner(xz).toVar();

	return vec3(corner.yz, corner.w).mul(vec3(1, getAround(xz), 1));
})();

/** How far a corner of the ground goes down there. `room`: what it does without surf */
export const getSurfRoom = (xz: any, room: any): any => Fn(() => {
	const down = float(room).toVar();

	If(SurfPlace.amount.greaterThan(0), () => {
		const around = getAround(xz).toVar();

		If(around.greaterThan(0), () => {
			const corner = readCorner(xz).toVar();

			down.assign(mix(down, corner.x, around.mul(corner.z)));
		});
	});

	return down;
})();

/** The same for what lies on the ground, between the corners: on the triangles the ground is drawn with */
export const getSurfRoomBelow = (xz: any): any => Fn(() => {
	const down = float(0).toVar();

	If(SurfPlace.amount.greaterThan(0), () => {
		If(getAround(xz).greaterThan(0), () => {
			const at = xz.sub(SurfPlace.corner).div(ShoreCell).toVar();
			const cell = floor(at).toVar();
			const local = at.sub(cell).toVar();
			const isEven = mod(cell.x.add(cell.y), 2).lessThan(0.5);
			const read = (x: number, z: number): any => {
				const place = cell.add(vec2(x, z)).mul(ShoreCell).add(SurfPlace.corner).toVar();
				const corner = readCorner(place).toVar();

				return corner.x.mul(corner.z).mul(getAround(place));
			};
			const [a, b, c, d] = [read(0, 0), read(1, 0), read(0, 1), read(1, 1)].map(value => value.toVar());
			const {x, y} = local;
			const even = select(
				x.greaterThan(y),
				a.mul(x.oneMinus()).add(b.mul(x.sub(y))).add(d.mul(y)),
				a.mul(y.oneMinus()).add(c.mul(y.sub(x))).add(d.mul(x))
			);
			const odd = select(
				x.add(y).greaterThan(1),
				b.mul(y.oneMinus()).add(c.mul(x.oneMinus())).add(d.mul(x.add(y).sub(1))),
				a.mul(x.add(y).oneMinus()).add(b.mul(x)).add(c.mul(y))
			);

			down.assign(select(isEven, even, odd));
		});
	});

	return down;
})();
