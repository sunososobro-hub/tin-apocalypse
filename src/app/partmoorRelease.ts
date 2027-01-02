// The whole map uses one Partmoor release. No live replacement after the game has started.
export type PartmoorBundle = Record<string, unknown> & {parts: Record<string, string>};
type Fetcher = typeof fetch;

export const Pin = 'aa6caa23f8655c60c4e8c908cfa3ac4b28c02843';
const Versions = 'https://raw.githubusercontent.com/sunososobro-hub/partmoor/main/versions.json';
const CDN = 'https://cdn.jsdelivr.net/combine/';
const PartPath = 'gh/sunososobro-hub/partmoor@';
const sha = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);

export function pickRelease(versions: unknown, pin = Pin): string {
	if (versions && typeof versions === 'object') {
		const v = versions as Record<string, unknown>;
		const wanted = Object.prototype.hasOwnProperty.call(v, 'tiecuo') ? v.tiecuo : v.default;
		if (sha(wanted)) return wanted;
	}
	return pin;
}

export function complete(local: PartmoorBundle, candidate: PartmoorBundle): boolean {
	return !!candidate?.parts &&
		Object.keys(local.parts).every(name => typeof candidate.parts[name] === 'string') &&
		new Set(Object.values(candidate.parts)).size === 1 &&
		Object.keys(local).every(name => Object.prototype.hasOwnProperty.call(candidate, name) && typeof candidate[name] === typeof local[name]);
}

// Bound the manifest separately: an unavailable version service must not prevent reading cached code.
async function getManifest(request: Fetcher, signal: AbortSignal, timeoutMs: number): Promise<unknown> {
	const controller = new AbortController();
	let cancelled: () => void;
	const cancellation = new Promise<null>(resolve => { cancelled = (): void => resolve(null); });
	const stop = (): void => { controller.abort(); cancelled(); };
	signal.addEventListener('abort', stop, {once: true});
	if (signal.aborted) stop();
	let timer: ReturnType<typeof setTimeout>;
	try {
		return await Promise.race([
			cancellation,
			(async (): Promise<unknown> => {
				try {
					const response = await request(Versions, {signal: controller.signal, cache: 'no-cache'});
					return response.ok ? await response.json() : null;
				} catch {
					return null;
				}
			})(),
			new Promise<null>(resolve => {
				timer = setTimeout(() => { stop(); resolve(null); }, timeoutMs);
			})
		]);
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', stop);
		stop();
	}
}

// Fetch the last known release concurrently with the manifest, in one immutable CDN request.
// On warm visits the same URL can be served from the browser's HTTP cache. Never publish it
// until the manifest has selected a release; on a new SHA fetch that entire release instead.
export async function fetchRelease(local: PartmoorBundle, request: Fetcher, signal: AbortSignal,
	lastRelease = Pin, manifestTimeoutMs = 5000): Promise<{version: string; sources: string[]}> {
	const initial = sha(lastRelease) ? lastRelease : Pin;
	const get = async (version: string): Promise<string[]> => {
		const url = CDN + Object.keys(local.parts).map(name => PartPath + version + '/dist/' + name + '.js').join(',');
		const response = await request(url, {signal, cache: 'force-cache'});
		if (!response.ok) throw new Error('partmoor: HTTP ' + response.status);
		return [await response.text()];
	};
	const prefetch = get(initial).catch(() => null);
	const manifest = await getManifest(request, signal, manifestTimeoutMs);
	if (signal.aborted) throw new Error('partmoor: cancelled');
	const version = manifest === null ? initial : pickRelease(manifest);
	const sources = version === initial ? await prefetch : await get(version);
	if (!sources) throw new Error('partmoor: release unavailable');
	return {version, sources};
}

/**
 * A part that only some places need, and that is too large to come with the game (#1400): of the release the game runs with. It has no bundled copy,
 * so whoever asks has to do without it when this throws
 * @param source what `choosePartmoor` gave; the bundled copies are those of the pin
 */
export async function fetchPart(name: string, source: string, request: Fetcher, evaluate: (sources: string[]) => Promise<PartmoorBundle>,
	timeoutMs = 20000): Promise<PartmoorBundle> {
	const abort = new AbortController();
	const timer = setTimeout(() => abort.abort(), timeoutMs);

	try {
		const response = await request(CDN + PartPath + (sha(source) ? source : Pin) + '/dist/' + name + '.js', {signal: abort.signal, cache: 'force-cache'});
		if (!response.ok) throw new Error('partmoor: HTTP ' + response.status);
		const bundle = await evaluate([await response.text()]);
		if (typeof bundle?.parts?.[name] !== 'string') throw new Error(`partmoor: no ${name}`);
		return bundle;
	} finally {
		clearTimeout(timer);
	}
}

export async function choosePartmoor(local: PartmoorBundle, request: Fetcher, evaluate: (sources: string[]) => Promise<PartmoorBundle>,
	timeoutMs = 12000, lastRelease = Pin): Promise<{bundle: PartmoorBundle; source: string}> {
	const abort = new AbortController();
	let timer: ReturnType<typeof setTimeout>;
	const offline = {bundle: local, source: 'local'};
	const remote = async (): Promise<typeof offline> => {
		const {version, sources} = await fetchRelease(local, request, abort.signal, lastRelease);
		if (abort.signal.aborted) return offline;
		const candidate = await evaluate(sources);
		return !abort.signal.aborted && complete(local, candidate) ? {bundle: candidate, source: version} : offline;
	};

	try {
		return await Promise.race([remote(), new Promise<typeof offline>(resolve => {
			timer = setTimeout(() => {
				abort.abort();
				resolve(offline);
			}, timeoutMs);
		})]);
	} catch (e) {
		console.warn('Partmoor online unavailable; using bundled copy', e);
		return offline;
	} finally {
		clearTimeout(timer);
		abort.abort();
	}
}
