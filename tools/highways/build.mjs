// Makes src/resources/highways.json, where the signs of the national freeways stand and what is on them, of what fetch.mjs kept:
//   node tools/highways/build.mjs <folder of fetch.mjs>
// Everything is from OpenStreetMap: names and numbers of the exits, where they lead, speed limits. The kilometres are worked out: an exit
// has the number of its kilometre, so the line through all of them says where each one is (the report says how well it fits).
// What is missing in the map is left out, nothing is made up. © OpenStreetMap contributors, ODbL. The format is in src/lib/scenery/highwaySigns.ts
import fs from 'node:fs';
import path from 'node:path';
import {Routes} from './fetch.mjs';

const folder = process.argv[2];
const read = name => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')).elements;

/** Meters before an exit at which it is announced */
const Ahead = [2000, 1000, 500];
/** Meters an announcement stays clear of the exit before it, and two signs of each other */
const AfterExit = 150;
const Apart = 90;
/** The speed limit: so far after an exit, and where it changes */
const SpeedAfter = 700;

const Kinds = {ahead: 0, exit: 1, km: 2, speed: 3};
const Ways = [['南', /南/], ['北', /北/], ['東', /東/], ['西', /西/]];
const meters = (a, b) => Math.hypot((b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), (b.lat - a.lat) * 110574);
const headingOf = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat) * 180 / Math.PI + 360) % 360;
const turnBetween = (a, b) => Math.abs((a - b + 540) % 360 - 180);

/** 圓山交流道 → 圓山, 湖口服務區 stays: that is what the signs say */
const shorten = name => name?.replace(/(系統)?交流道$/, '$1').replace(/出口(匝道)?$/, '').trim();
const shortenEnglish = name => name?.replace(/\s*(System\s+)?Interch\w*$/i, (all, system) => system ? ' System' : '').replace(/\s*(Exit|Offramp)$/i, '').trim();

const roads = [];
const exits = [];
const signs = [];
const lit = new Map();
/** The kilometre each route of `Routes` begins at, one way and the other */
const zeros = new Map();
/** What the exits of each road say: where they should be by the length of the road, and how far that is from their number */
const told = new Map();
/** Kilometres around a place whose exits count */
const Spread = 6;

// Twice: what the exits of both ways say about the kilometres is only known after the first time
for (const isLast of [false, true]) {
[roads, exits, signs].forEach(list => list.splice(0));

for (const [ref, ids] of Object.entries(Routes)) {
	for (const [turn, id] of ids.entries()) {
		const elements = read(`route-${id}.json`);
		const nodes = new Map(elements.filter(e => e.type === 'node').map(e => [e.id, e]));
		const relation = elements.find(e => e.id === id);
		const members = new Set(relation.members.filter(m => m.type === 'way').map(m => m.ref));
		const ways = elements.filter(e => e.type === 'way' && members.has(e.id) && e.tags.highway === 'motorway');
		const title = `${relation.tags.name} ${relation.tags['name:zh'] ?? ''}`.replace(/.*[(（]/, '');
		/** Every step of the road: from, to, its way */
		const after = new Map();
		const before = new Map();

		for (const way of ways) {
			const list = way.tags.oneway === '-1' ? [...way.nodes].reverse() : way.nodes;

			for (let i = 1; i < list.length; i++) {
				const step = {a: nodes.get(list[i - 1]), b: nodes.get(list[i]), way, length: meters(nodes.get(list[i - 1]), nodes.get(list[i]))};

				after.set(step.a.id, [...after.get(step.a.id) ?? [], step]);
				before.set(step.b.id, [...before.get(step.b.id) ?? [], step]);
			}
		}

		// How far every place is from the start, along the road. Where two parts join, the longer way counts: short cuts do not
		const starts = [...after.keys()].filter(n => !before.has(n));
		const ends = [...before.keys()].filter(n => !after.has(n));
		const run = new Map();
		let first = null;
		let longest = -1;

		const walk = from => {
			const found = new Map([[from, 0]]);
			const queue = [[0, from]];

			while (queue.length) {
				queue.sort((p, q) => p[0] - q[0]);

				const [distance, node] = queue.shift();

				if (distance > found.get(node)) {
					continue;
				}

				for (const step of after.get(node) ?? []) {
					if (distance + step.length < (found.get(step.b.id) ?? Infinity)) {
						found.set(step.b.id, distance + step.length);
						queue.push([distance + step.length, step.b.id]);
					}
				}
			}

			return found;
		};

		for (const start of starts) {
			const found = walk(start);
			const far = Math.max(...found.values());

			if (far > longest) {
				[longest, first] = [far, found];
			}
		}

		first.forEach((distance, node) => run.set(node, distance));

		/** The roads that leave the route at a node */
		const getRamps = node => read(`node-${node.id}.json`).filter(way => !members.has(way.id) && /^(motorway|trunk|primary)(_link)?$|_link$/.test(way.tags?.highway ?? '') &&
			way.nodes.includes(node.id) && (way.tags.oneway === '-1' ? way.nodes.at(-1) === node.id ? false : way.nodes[0] !== node.id : way.nodes.at(-1) !== node.id));
		const junctions = [...nodes.values()].filter(n => n.tags?.highway === 'motorway_junction' && run.has(n.id));
		const leaving = [];

		for (const node of junctions) {
			lit.set(node.id, [Math.round(node.lon * 1e5), Math.round(node.lat * 1e5)]);

			const ramps = getRamps(node);
			const name = shorten(node.tags['name:zh'] ?? node.tags.name);

			if (ramps.length && name && /\p{Script=Han}/u.test(name) && !/^(高速公路局|高雄端|楊梅端)/.test(name) && !/端( \d+)?$/.test(name)) {
				const to = ramps.map(({tags}) => tags.destination).filter(Boolean).flatMap(text => text.split(';')).map(text => text.replace(/[（(].*$/, '').trim());
				const number = (node.tags.ref ?? '').match(/\d+[A-Z]?$/)?.[0] ?? '';

				leaving.push({node, run: run.get(node.id), name, number, english: shortenEnglish(node.tags['name:en']) ?? '', km: number ? parseInt(number, 10) : null,
					to: [...new Set(to)].filter(text => /^\p{Script=Han}{2,6}$/u.test(text) && text !== name).slice(0, 3)});
			}
		}

		// The kilometre of the start: as many exits as can be have the number of the kilometre they are in
		const sign = turn === 0 ? 1 : -1;
		const numbered = leaving.filter(({km, node}) => km !== null && !/高架/.test(node.tags.ref));
		let best = [-1, 0];

		for (let zero = -60; zero < 460; zero += 0.05) {
			const good = numbered.filter(({run: r, km}) => Math.floor(zero + sign * r / 1000) === km).length;
			const near = numbered.reduce((sum, {run: r, km}) => sum + Math.max(0, 1 - Math.abs(zero + sign * r / 1000 - km - 0.5)), 0);

			if (good + near / 100 > best[0]) {
				best = [good + near / 100, zero];
			}
		}

		// An exit begins some 400 m before the middle of its interchange, which has the number: too early one way, too late the other way.
		// Halfway between the two it is right
		const mine = best[1] - (turn ? longest / 1000 : 0);

		zeros.set(`${ref} ${turn}`, mine);

		const other = zeros.get(`${ref} ${1 - turn}`) ?? mine;
		const getEven = r => (mine + other) / 2 + (turn ? longest / 1000 : 0) + sign * r / 1000;

		// The road has been moved here and there since its kilometres were counted: what the exits around say, both ways, the nearer the more
		told.set(`${ref} ${turn}`, numbered.map(({run: r, km}) => [getEven(r), km + 0.5 - getEven(r)]));

		const around = [0, 1].flatMap(either => told.get(`${ref} ${either}`) ?? []);

		const getKm = r => {
			const even = getEven(r);
			const weights = around.map(([at, more]) => [Math.exp(-(((at - even) / Spread) ** 2) / 2) * (Math.abs(more) < 2 ? 1 : 0), more]);
			const sum = weights.reduce((all, [w]) => all + w, 0);

			return even + (sum > 0.01 ? weights.reduce((all, [w, more]) => all + w * more, 0) / sum : 0);
		};
		const off = numbered.map(({run: r, km}) => Math.abs(best[1] + sign * r / 1000 - km - 0.5)).sort((p, q) => p - q);
		const way = (Ways.find(([, pattern]) => pattern.test(title)) ?? [null])[0];

		isLast && console.log(`${ref} ${relation.tags.name}: ${(longest / 1000).toFixed(1)} km, ${starts.length} starts, ${ends.length} ends, ${junctions.length} junctions, ${leaving.length} exits, ` +
			`zero ${mine.toFixed(2)}, ${Math.floor(best[0])} of ${numbered.length} in their kilometre, half of them less than ${off[off.length >> 1].toFixed(2)} off, worst ` +
			numbered.map(({run: r, km, name}) => [Math.abs(best[1] + sign * r / 1000 - km - 0.5), name]).sort((p, q) => q[0] - p[0]).slice(0, 3).map(([d, name]) => `${name} ${d.toFixed(1)}`).join(' '));

		// Numbers that are far from where they are would put a wrong number on every plate around them
		const fits = off[off.length >> 1] < 0.6;
		const road = roads.push([ref, way ?? '']) - 1;
		const taken = [];

		const put = (at, heading, kind, ...more) => {
			if (taken.some(({lon, lat}) => meters(at, {lon, lat}) < Apart)) {
				return false;
			}

			taken.push(at);
			signs.push([Math.round(at.lon * 1e5), Math.round(at.lat * 1e5), Math.round(heading) % 360, kind, road, ...more]);

			return true;
		};

		/** So many meters before a node, going back along the straightest road; null past the start */
		const goBack = (node, distance) => {
			let heading = null;
			let left = distance;
			let at = node;

			for (;;) {
				const step = (before.get(at.id) ?? []).sort((p, q) => heading === null ? 0 : turnBetween(headingOf(p.a, p.b), heading) - turnBetween(headingOf(q.a, q.b), heading))[0];

				if (!step) {
					return null;
				}

				heading = headingOf(step.a, step.b);

				if (step.length >= left) {
					const t = left / step.length;

					return {at: {lon: step.b.lon + (step.a.lon - step.b.lon) * t, lat: step.b.lat + (step.a.lat - step.b.lat) * t}, heading, step, run: (run.get(step.b.id) ?? 0) - left};
				}

				left -= step.length;
				at = step.a;
			}
		};

		leaving.sort((p, q) => p.run - q.run);

		const numbers = leaving.map(({name, english, number, to}) => exits.push([name, english, number, ...to]) - 1);

		for (const [i, {node, run: r}] of leaving.entries()) {
			const heading = headingOf((before.get(node.id) ?? after.get(node.id))[0].a, (before.get(node.id) ?? after.get(node.id))[0].b);

			put(node, heading, Kinds.exit, numbers[i]);

			for (const distance of Ahead) {
				if (i && r - distance < leaving[i - 1].run + AfterExit) {
					continue;
				}

				const spot = goBack(node, distance);
				const next = leaving.slice(i + 1).find(exit => exit.name !== leaving[i].name);

				if (spot) {
					put(spot.at, spot.heading, Kinds.ahead, numbers[i], distance, ...next ? [numbers[leaving.indexOf(next)], Math.round((next.run - r + distance) / 1000)] : []);
				}
			}
		}

		// Along every way: kilometres, and the limit some way after each exit and where it changes
		for (const list of after.values()) {
			for (const step of list) {
				const [from, to] = [run.get(step.a.id), run.get(step.b.id)];

				if (from === undefined || to === undefined || Math.abs(to - from - step.length) > 1) {
					continue;
				}

				const at = distance => ({lon: step.a.lon + (step.b.lon - step.a.lon) * distance / step.length, lat: step.a.lat + (step.b.lat - step.a.lat) * distance / step.length});
				const heading = headingOf(step.a, step.b);
				const limit = parseInt(step.way.tags.maxspeed, 10);
				const changes = before.get(step.a.id)?.some(({way: w}) => w.tags.maxspeed !== step.way.tags.maxspeed);

				if (limit >= 40 && limit <= 110 && (changes || leaving.some(exit => exit.run + SpeedAfter > from && exit.run + SpeedAfter <= to))) {
					put(at(0), heading, Kinds.speed, limit);
				}

				const [low, high] = [getKm(from), getKm(to)].sort((p, q) => p - q);

				for (let km = Math.ceil(low); fits && km < high; km++) {
					if (km > 0) {
						put(at((km - getKm(from)) / (getKm(to) - getKm(from)) * step.length), heading, Kinds.km, km);
					}
				}
			}
		}
	}
}
}

signs.sort((p, q) => p[0] - q[0]);

const data = {
	source: '© OpenStreetMap contributors, ODbL 1.0', made: new Date().toISOString().slice(0, 10), roads, exits, junctions: [...lit.values()].sort((p, q) => p[0] - q[0]), signs
};
const text = '{\n' + Object.entries(data).map(([key, value]) => `"${key}": ` + (Array.isArray(value) ? '[\n' + value.map(line => JSON.stringify(line)).join(',\n') + '\n]' : JSON.stringify(value))).join(',\n') + '\n}\n';

fs.writeFileSync(new URL('../../src/resources/highways.json', import.meta.url), text);
console.log(`${roads.length} roads, ${exits.length} exits, ${signs.length} signs (${[0, 1, 2, 3].map(k => signs.filter(s => s[3] === k).length)}), ${lit.size} junctions, ${Math.round(text.length / 1024)} KB`);
