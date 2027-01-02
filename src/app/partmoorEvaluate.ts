import type {PartmoorBundle} from './partmoorRelease';

// Identical transform to webpack's bundled parts: safe-area and viewport units must follow the
// rotated game on phones (#607), even when the original script is served from a CDN.
const transform: (source: string) => string = require('../../tools/turn-loader.js');

export default function evaluateParts(sources: string[]): Promise<PartmoorBundle> {
	return new Promise((resolve, reject) => {
		// A single script stages every part synchronously. Always restore the live object, even if
		// evaluation throws or the caller has already timed out. Only the caller publishes a complete bundle.
		const body = [
			'(() => { const saved = globalThis.Partmoor; try { globalThis.Partmoor = {parts: {}};',
			...sources.map(transform),
			'document.currentScript.partmoorResult = globalThis.Partmoor; } finally { globalThis.Partmoor = saved; } })();'
		].join('\n');
		const url = URL.createObjectURL(new Blob([body], {type: 'text/javascript'}));
		const script = document.createElement('script') as HTMLScriptElement & {partmoorResult?: PartmoorBundle};
		const finish = (result?: PartmoorBundle): void => {
			script.remove();
			URL.revokeObjectURL(url);
			if (result) resolve(result);
			else reject(new Error('Partmoor release could not be evaluated'));
		};
		script.onload = (): void => finish(script.partmoorResult);
		script.onerror = (): void => finish();
		script.src = url;
		document.head.append(script);
	});
}
