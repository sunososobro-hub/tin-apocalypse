// Downloads what OpenStreetMap says about the national freeways: node tools/highways/fetch.mjs <folder>
// Both ways of each (`Routes`), and the roads that leave at every motorway_junction (for `destination`): some 500 small requests to the
// OpenStreetMap API, one after the other. Files that are there already are not asked for again: delete the folder for new data.
// Then `build.mjs` makes `src/resources/highways.json` of them. © OpenStreetMap contributors, ODbL
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The relations, first the way the kilometres go up */
export const Routes = {
	'1': [3745870, 3745869], '2': [4108023, 4108022], '3': [3846512, 3876887], '3甲': [4107465, 4107464], '4': [4484388, 4484389],
	'5': [3824463, 3824462], '6': [4484364, 4484365], '8': [4484356, 4484357], '10': [4484338, 4484339]
};
const Agent = 'tin-apocalypse-sign-data/1 (github.com/sunososobro-hub/tin-apocalypse)';
const folder = process.argv[2];

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function get(what, name) {
	const file = path.join(folder, name);

	if (!fs.existsSync(file)) {
		// curl, as it knows the proxy and the certificates of the machine
		const text = execFileSync('curl', ['-sSf', '-m', '120', '--retry', '3', '-A', Agent, `https://api.openstreetmap.org/api/0.6/${what}`], {maxBuffer: 1e9});

		JSON.parse(text);
		fs.writeFileSync(file, text);
		await wait(400);
	}

	return JSON.parse(fs.readFileSync(file, 'utf8')).elements;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
	fs.mkdirSync(folder, {recursive: true});

	const junctions = new Set();

	for (const ids of Object.values(Routes)) {
		for (const id of ids) {
			const elements = await get(`relation/${id}/full.json`, `route-${id}.json`);

			elements.filter(({type, tags}) => type === 'node' && tags?.highway === 'motorway_junction').forEach(({id: node}) => junctions.add(node));
			console.log(id, elements.find(e => e.id === id).tags.name, elements.length);
		}
	}

	for (const id of junctions) {
		await get(`node/${id}/ways.json`, `node-${id}.json`);
	}

	console.log(`${junctions.size} junctions`);
}
