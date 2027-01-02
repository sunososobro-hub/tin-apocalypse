/**
 * @jest-environment node
 */
// The part of partmoor the players get (its versions.json) must have everything the game uses, or the whole
// online version is dropped for the bundled copy and releases do nothing (#1022).
import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import {complete, PartmoorBundle, pickRelease, Pin} from './partmoorRelease';

const Raw = 'https://raw.githubusercontent.com/sunososobro-hub/partmoor/';
const localFile = path.resolve('src/app/partmoorLocal.ts');
const files = [...fs.readFileSync(localFile, 'utf8').matchAll(/import\s+'([^']+\.js)'/g)]
	.map(match => path.resolve(path.dirname(localFile), match[1]));

// The parts only define things when they load; these are all they touch while doing so.
function load(sources: string[]): PartmoorBundle {
	const context: Record<string, unknown> = {console, navigator: {userAgent: ''}, location: {search: ''},
		document: {documentElement: {style: {}}, createElement: (): object => ({style: {}, getContext: (): null => null}), addEventListener: (): void => undefined},
		addEventListener: (): void => undefined, matchMedia: (): object => ({matches: false, addEventListener: (): void => undefined})};
	Object.assign(context, {window: context, self: context, globalThis: context, Partmoor: {parts: {}}});
	vm.createContext(context);
	for (const source of sources) vm.runInContext(source, context);
	return context.Partmoor as PartmoorBundle;
}

// curl, not fetch: it follows the proxy settings of the places this runs in. null: could not ask.
function read(url: string): {status: number; body: string} | null {
	try {
		const out = execFileSync('curl', ['-sS', '--max-time', '15', '--retry', '2', '-w', '\n%{http_code}', url],
			{encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'ignore']});
		const cut = out.lastIndexOf('\n');
		const status = Number(out.slice(cut + 1));
		return status === 200 || status === 404 ? {status, body: out.slice(0, cut)} : null;
	} catch {
		return null;
	}
}

test('the released partmoor and the reviewed pin have every part the game uses', () => {
	const local = load(files.map(file => fs.readFileSync(file, 'utf8')));
	const names = Object.keys(local.parts);
	expect(names.length).toBe(files.length);

	const manifest = read(Raw + 'main/versions.json');
	const releases = new Set([Pin, ...(manifest ? [pickRelease(JSON.parse(manifest.body))] : [])]);
	for (const release of releases) {
		const got = names.map(name => ({name, answer: read(Raw + release + '/dist/' + name + '.js')}));
		// no network: nothing to judge. A file that is not there is a real failure.
		if (got.some(part => !part.answer)) return console.warn('partmoor not reachable, release not checked');
		expect({release, missing: got.filter(part => part.answer.status === 404).map(part => part.name)}).toEqual({release, missing: []});
		expect({release, complete: complete(local, load(got.map(part => part.answer.body)))}).toEqual({release, complete: true});
	}
}, 120000);

test('and the part that is only fetched by the sea (#1400)', () => {
	const manifest = read(Raw + 'main/versions.json');

	for (const release of new Set([Pin, ...(manifest ? [pickRelease(JSON.parse(manifest.body))] : [])])) {
		const answer = read(Raw + release + '/dist/surf.js');

		if (!answer) return console.warn('partmoor not reachable, release not checked');
		expect({release, status: answer.status}).toEqual({release, status: 200});

		const {createSurf, surfSheet, surfSheetAt} = load([answer.body]);

		expect([createSurf, surfSheet, surfSheetAt].map(part => typeof part)).toEqual(['function', 'function', 'function']);
	}
}, 120000);
