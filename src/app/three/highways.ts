import {getHighwayRules} from "~/app/world/bridgeRules";
import type {ThreeContext, ThreePart} from "~/app/three/parts";
import createSurface from "~/app/three/train/surfaces";

// The national freeways (#1440): only their door. Decks, shoulders and where the barriers go come from `bridges.ts`; what draws barriers, signs and
// lamps, with its models and the names on the signs, is asked for once there is a freeway around

export default function createHighways(context: ThreeContext): ThreePart {
	if (!getHighwayRules(location.search)) {
		return {};
	}

	let part: ThreePart = null;
	let isAsked = false;

	return {
		update(deltaTime: number): void {
			if (context.highways && !isAsked) {
				isAsked = true;
				import("~/app/three/highwayThings").then(({default: create}) => create(context, createSurface('viaduct_parapet'))).then(made => {
					part = made;
				}).catch(error => {
					console.error('highways:', error);
					setTimeout(() => {
						isAsked = false;
					}, 30000);
				});
			}

			part?.update(deltaTime);
		}
	};
}
