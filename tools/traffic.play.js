// The traffic for SECONDS=10 seconds of its own time (#1460): a picture every EVERY=4 tenths of a second with PICTURES=1, and what went wrong.
//   REAL=1 WAIT=60000 STEP=100 PICTURES=1 QUERY='mode=relax&nostats=1&day=1' PROBE=tools/systems-probe.js PLAY=tools/traffic.play.js node tools/preview.mjs <folder> yuanshan=25.07480,121.52640,24,115,45
// NODRAW=1 draws nothing until the pictures begin, many times faster. SECONDS=300 without PICTURES: for long. HOLD=45 seconds before it begins: traffic on its way, models there.
// Told: how many vehicles, how many of them move; jumps, those that came or went nearer than SIGHT=120 metres in or close beside the picture, two in each other, who stood for longer than STUCK=60 seconds
// CLOCK=2026-12-26T13:00Z: the light of that time, in the scenery mode too, which has its own
const E = process.env, seconds = +(E.SECONDS || 10), hold = +(E.HOLD || 0);
await p.waitForFunction(() => window.gameSystems?.street?.nearLanes.length && window.gameSystems.street.isTuned, null, {timeout: 900000});
await p.evaluate(([sight, stuck]) => {
	const {street, controls} = window.gameSystems, ids = new Map(), last = new Map(), stood = new Map();
	const told = {steps: 0, sum: 0, moving: 0, jumps: [], came: [], went: [], overlaps: [], stuck: [], kinds: {}};
	const corners = ({x, z, heading, length, width}, k) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + (Math.sin(heading) * a * length / 2 + Math.cos(heading) * b * width / 2) * k, z + (Math.cos(heading) * a * length / 2 - Math.sin(heading) * b * width / 2) * k]);
	const apart = (p, q) => [p, q].some(shape => shape.some(([x, z], i) => { const [a, b] = shape[(i + 1) % 4], n = [z - b, a - x], on = s => s.map(([u, v]) => u * n[0] + v * n[1]), [r, t] = [on(p), on(q)]; return Math.max(...r) <= Math.min(...t) || Math.max(...t) <= Math.min(...r); }));
	window.trafficWatch = (dt, first) => {
		// how high each one stands: on an interchange roads lie over each other
		const heights = new Map([...street.cars, ...street.motorcycles, ...street.ridden ?? []].map(one => [`${one.x.toFixed(2)} ${one.z.toFixed(2)}`, one.y]));
		const {x, z} = controls.personPosition, k = street.laneTraffic?.scale ?? 1.1, now = new Map(), at = told.steps * dt;
		for (const [level, list] of [['ground', street.shown], ['up', street.shownUp]]) for (const one of list) {
			if (!ids.has(one.vehicle)) ids.set(one.vehicle, ids.size);
			now.set(one.vehicle, {...one, level, y: heights.get(`${one.x.toFixed(2)} ${one.z.toFixed(2)}`), isSeen: street.isInPicture?.(one.x, one.z, k) ?? true, away: Math.hypot(one.x - x, one.z - z) / k});
		}
		for (const [vehicle, is] of now) {
			const was = last.get(vehicle), id = `${vehicle.type}${ids.get(vehicle)}`, place = `${id} at ${at.toFixed(1)} s, ${is.away.toFixed(0)} m off`;
			if (!was) { if (!first && is.away < sight && is.isSeen) told.came.push(place); continue; }
			const metres = Math.hypot(is.x - was.x, is.z - was.z) / k;
			if (metres > 0.01) told.moving++;
			if (metres > 30 * dt * 1.5) told.jumps.push(`${place}: ${metres.toFixed(1)} m`);
			const wait = metres > 0.01 ? 0 : (stood.get(vehicle) ?? 0) + dt;
			if (wait >= stuck && (stood.get(vehicle) ?? 0) < stuck) told.stuck.push(`${place} ${vehicle.route ? '' : 'no lanes'}`);
			stood.set(vehicle, wait);
		}
		for (const [vehicle, was] of last) if (!now.has(vehicle) && was.away < sight && was.isSeen) told.went.push(`${vehicle.type}${ids.get(vehicle)} at ${at.toFixed(1)} s, ${was.away.toFixed(0)} m off${vehicle.hidden ? ', hidden' : ''}`);
		if (told.steps % 5 === 0) { const all = [...now.values()]; all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (a.level === b.level && !(Math.abs(a.y - b.y) > 2 * k) && Math.hypot(a.x - b.x, a.z - b.z) < 14 * k && !apart(corners(a, k), corners(b, k))) told.overlaps.push(`${a.vehicle.type}${ids.get(a.vehicle)} ${b.vehicle.type}${ids.get(b.vehicle)} at ${at.toFixed(1)} s, ${a.away.toFixed(0)} m off, heights ${((a.y - b.y) / k).toFixed(1)}, ${Math.cos(a.heading - b.heading) < -0.5 ? 'oncoming' : 'same way or across'}`); })); }
		last.clear(); now.forEach((value, key) => last.set(key, value));
		told.steps++; told.sum += now.size;
		return told;
	};
}, [+(E.SIGHT || 120), +(E.STUCK || 60)]);
if (E.CLOCK) await p.evaluate(t => {
	for (const e of document.querySelectorAll('*')) {
		const key = Object.keys(e).find(k => k.startsWith('__reactContainer$')), todo = key ? [e[key]] : [];
		while (todo.length) { const f = todo.pop(), v = f?.memoizedProps?.value; if (v && typeof v.setTime === 'function') return v.setTime(t); if (f) todo.push(f.sibling, f.child); }
	}
	throw new Error('no clock in the page');
}, Date.parse(E.CLOCK));
// the systems move by a tenth of a second in each frame at the most
const go = () => p.evaluate(() => new Promise(y => { stepClock(100); let n = 0; const f = () => ++n < 2 ? requestAnimationFrame(f) : y(); requestAnimationFrame(f); }));
for (let i = 0; i < hold * 10; i++) await go();
await p.evaluate(() => { window.trafficWatch(0.1, true); });
if (E.PICTURES) await p.evaluate(async () => { window.drawNow = true; for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame); const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth - a.clientWidth)[0]; for (let e = c; e && e !== document.body; e = e.parentElement) for (const o of e.parentElement.children) if (o !== e) o.style.display = 'none'; });
for (let i = 0; i < seconds * 10; i++) {
	const isShot = E.PICTURES && i % +(E.EVERY || 4) === 0;
	// only what is photographed has to be drawn
	await p.evaluate(isShot => { window.drawNow = isShot; }, isShot);
	await go();
	await p.evaluate(() => { window.trafficWatch(0.1); });
	if (i % 300 === 299) console.log(`${(i + 1) / 10} s`);
	if (isShot) { await shot(`f${String(i).padStart(3, '0')}`); await p.evaluate(() => { window.drawNow = false; }); }
}
const told = await p.evaluate(() => { const t = window.trafficWatch(0.1); return {...t, shown: +(t.sum / t.steps).toFixed(1), moving: +(t.moving / t.steps).toFixed(1)}; });
for (const key of ['jumps', 'came', 'went', 'overlaps', 'stuck']) told[key] = [told[key].length, ...told[key].slice(0, 12)];
console.log(JSON.stringify(told, null, 1));
