import getMotorwayLanes from "./motorwayLanes";
import VectorFeatureCollection from "~/lib/tile-processing/vector/features/VectorFeatureCollection";
import type VectorPolyline from "~/lib/tile-processing/vector/features/VectorPolyline";

const Size = 611.4962158203125;
const road = (roadClass: string, points: [number, number][]): VectorPolyline => ({
	type: 'polyline', nodes: points.map(([x, y]) => ({type: 'node', x, y})), descriptor: {type: 'path', pathType: 'roadway', pathMaterial: 'asphalt', roadClass}
} as unknown as VectorPolyline);
const create = (polylines: VectorPolyline[]): VectorFeatureCollection => ({nodes: [], polylines, areas: []} as unknown as VectorFeatureCollection);
const own = [road('motorway', [[300, 10], [300, Size + 20]]), road('motorway_link', [[300, 560], [310, Size + 20]])];

test('without a motorway nothing next door is read', async () => {
	const getFeaturesOfTypes = jest.fn();

	expect(await getMotorwayLanes([road('primary', [[300, 10], [300, Size + 20]])], {getFeaturesOfTypes}, 10, 20, 16, () => undefined)).toBeUndefined();
	expect(getFeaturesOfTypes).not.toHaveBeenCalled();
});

test('the roads of the tiles a motorway comes from and goes to are read once, moved, and without what is no road', async () => {
	const getFeaturesOfTypes = jest.fn(async () => create([road('motorway', [[1, 2], [3, 4]]), {descriptor: {type: 'path', pathType: 'footway'}, nodes: []} as unknown as VectorPolyline]));
	const moved: string[] = [];
	const read = (x: number): ReturnType<typeof getMotorwayLanes> => getMotorwayLanes(own, {getFeaturesOfTypes}, x, 20, 16, (_, tx, ty) => moved.push(`${tx}/${ty}`));
	const {around} = await read(100) as {around: {dx: number; dy: number; map: VectorFeatureCollection}[]};

	expect(around.map(({dx, dy}) => [dx, dy])).toContainEqual([1, 0]);
	expect(moved.sort()).toEqual(around.map(({dx, dy}) => `${100 + dx}/${20 + dy}`).sort());
	expect(around.every(({map}) => map.polylines.length === 1)).toBe(true);

	const calls = getFeaturesOfTypes.mock.calls.length;

	await read(100);
	expect(getFeaturesOfTypes).toHaveBeenCalledTimes(calls);
});

test('a tile that cannot be read is left out, and asked for again', async () => {
	const getFeaturesOfTypes = jest.fn(async (): Promise<VectorFeatureCollection> => {
		throw new Error('no such tile');
	});

	expect(await getMotorwayLanes(own, {getFeaturesOfTypes}, 200, 20, 16, () => undefined)).toEqual({around: []});

	const calls = getFeaturesOfTypes.mock.calls.length;

	await getMotorwayLanes(own, {getFeaturesOfTypes}, 200, 20, 16, () => undefined);
	expect(getFeaturesOfTypes.mock.calls.length).toBe(calls * 2);
});
