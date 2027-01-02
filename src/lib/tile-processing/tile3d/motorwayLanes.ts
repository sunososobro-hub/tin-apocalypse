import type {MotorwayLanes} from "../../../../mapmoor/roads";
import getMapmoor from "~/lib/mapmoor";
import VectorFeatureCollection from "~/lib/tile-processing/vector/features/VectorFeatureCollection";
import type VectorPolyline from "~/lib/tile-processing/vector/features/VectorPolyline";
import type {VectorReader} from "~/lib/tile-processing/vector/providers/vectorReader";

/** What the lanes ask of a tile next door: its roads and its traffic lights */
type Roads = Pick<VectorFeatureCollection, 'nodes' | 'polylines'>;

/** One worker makes tiles side by side, and each of them is next door to several */
const Known: Map<string, Promise<Roads | null>> = new Map();
const MaxKnown = 60;

const isMotorway = ({descriptor: {pathType, roadClass}}: VectorPolyline): boolean => pathType === 'roadway' && /^motorway/.test(roadClass ?? '');

/**
 * Motorways in the lane graph of a tile (#1439). A ramp lies on the road that it leaves for two hundred metres, and where the lanes part
 * has to come out the same from both sides of a border: so the roads next door are read too
 * @param toWorld moves the nodes of a tile as it comes to its own corner
 * @returns what `createLaneGraph` takes as `motorways`; undefined without any, and its answer is as it would be without this
 */
export default async function getMotorwayLanes(
	polylines: VectorPolyline[], provider: Pick<VectorReader, 'getFeaturesOfTypes'>, x: number, y: number, zoom: number,
	toWorld: (map: VectorFeatureCollection, x: number, y: number) => void
): Promise<MotorwayLanes | undefined> {
	if (!polylines.some(isMotorway)) {
		return undefined;
	}

	const read = (tx: number, ty: number): Promise<Roads | null> => {
		const key = `${zoom}/${tx}/${ty}`;
		let roads = Known.get(key);

		if (!roads) {
			roads = provider.getFeaturesOfTypes(tx, ty, zoom, ['path', 'trafficSignals']).then(tile => {
				toWorld(tile, tx, ty);

				return {nodes: tile.nodes, polylines: tile.polylines.filter(({descriptor}) => descriptor.pathType === 'roadway')};
			}).catch(() => {
				// Outside the map, or the server cannot be reached: the lanes go by what is on their own tile
				Known.delete(key);

				return null;
			});
			Known.set(key, roads);

			if (Known.size > MaxKnown) {
				Known.delete(Known.keys().next().value);
			}
		}

		return roads;
	};
	const tiles = getMapmoor().getLaneTilesAround({polylines} as Parameters<ReturnType<typeof getMapmoor>['getLaneTilesAround']>[0]);
	const around = await Promise.all(tiles.map(async ([dx, dy]) => ({dx, dy, map: await read(x + dx, y + dy)})));

	return {around: around.filter(({map}) => map !== null) as MotorwayLanes['around']};
}
