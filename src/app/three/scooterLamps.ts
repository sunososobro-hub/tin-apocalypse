import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import StreetSystem from "~/app/systems/StreetSystem";
import type {ThreeContext, ThreePart} from "~/app/three/parts";

// The head and tail lamps of the scooters somebody rides (#1460). Cars and motorcycles have lamps of a material of their own
// (carMaterials.ts); the scooter is one piece in plain colours, so its light is laid over it: one soft spot for each lamp, on
// at the same hour as those of the cars. No light falls on the road, as with the cars

/** 估：as many as are ever in sight, nearest or not */
const Most = 128;
/** Where they are on the model, metres: up from the road, ahead of its middle; how wide the light is; its colour, linear */
const Lamps = [
	{up: 0.93, ahead: 0.62, size: 0.42, color: [4.5, 3.9, 2.9], way: 1},
	{up: 0.65, ahead: -0.82, size: 0.26, color: [2.4, 0.06, 0.03], way: -1}
];

export default function createScooterLamps(context: ThreeContext): ThreePart {
	const {positionGeometry, attribute, uv, vec4, vec3, smoothstep, cameraViewMatrix, cameraProjectionMatrix, modelWorldMatrix, varying} = TSL;
	const count = Most * Lamps.length;
	/** Its place and how wide; which way it shines; its colour */
	const places = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
	const ways = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
	const colors = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
	const square = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();

	geometry.index = square.index;
	geometry.setAttribute('position', square.attributes.position);
	geometry.setAttribute('uv', square.attributes.uv);
	geometry.setAttribute('lamp', places);
	geometry.setAttribute('way', ways);
	geometry.setAttribute('tone', colors);
	geometry.instanceCount = 0;
	[places, ways, colors].forEach(numbers => numbers.setUsage(THREE.DynamicDrawUsage));

	const material = new THREE.MeshBasicNodeMaterial();

	material.transparent = true;
	material.depthWrite = false;
	material.blending = THREE.AdditiveBlending;
	material.fog = false;

	const lamp = attribute('lamp', 'vec4');
	const way = attribute('way', 'vec2');
	const middle = cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(lamp.xyz, 1));
	const shines = cameraViewMatrix.mul(vec4(way.x, 0, way.y, 0)).xyz;

	material.vertexNode = cameraProjectionMatrix.mul(middle.add(vec4(positionGeometry.xy.mul(lamp.w), 0, 0)));

	// nobody sees a lamp from behind
	const facing = varying(smoothstep(0, 0.35, middle.xyz.normalize().negate().dot(shines)));
	const inside = uv().sub(0.5).length().mul(2).oneMinus().max(0);

	material.colorNode = vec3(varying(attribute('tone', 'vec3')));
	// a small bright lamp with a little haze around it
	material.opacityNode = inside.pow(3).mul(0.35).add(smoothstep(0.62, 0.8, inside)).min(1)
		.mul(facing).mul(smoothstep(0, 0.1, context.view.windowLight));

	const mesh = new THREE.Mesh(geometry, material);
	let isReady = false;
	let isAsked = false;

	mesh.name = 'scooterLamps';
	// moved in the shader: a bounding sphere would not know
	mesh.frustumCulled = false;
	mesh.visible = false;

	return {
		update(): void {
			const {ridden} = context.systemManager.getSystem(StreetSystem);
			const isOn = context.view.windowLight.value > 0 && ridden.length > 0;

			if (isOn && !isAsked) {
				isAsked = true;
				context.warmup.prepare(mesh).then(() => {
					isReady = true;
					context.world.add(mesh);
				});
			}

			mesh.visible = isOn && isReady;

			if (!mesh.visible) {
				return;
			}

			// near the scooters: graphics cards count in floats
			mesh.position.set(Math.round(ridden[0].x), 0, Math.round(ridden[0].z));
			let i = 0;

			for (const {x, y, z, heading, scale} of ridden.slice(0, Most)) {
				const [sin, cos] = [Math.sin(heading), Math.cos(heading)];

				for (const {up, ahead, size, color, way: to} of Lamps) {
					places.setXYZW(
						i, x + sin * ahead * scale - mesh.position.x, y + up * scale, z + cos * ahead * scale - mesh.position.z, size * scale
					);
					ways.setXY(i, sin * to, cos * to);
					colors.setXYZ(i++, color[0], color[1], color[2]);
				}
			}

			geometry.instanceCount = i;
			[places, ways, colors].forEach(numbers => numbers.needsUpdate = true);
		}
	};
}
