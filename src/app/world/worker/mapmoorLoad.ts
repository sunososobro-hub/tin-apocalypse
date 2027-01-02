import {loadMapmoor, LoadOptions, ReleaseRef, WorkerLike} from "../../../../mapmoor/loader.js";
import {MapmoorNeeds, setMapmoor} from "~/lib/mapmoor";
import * as config from "~/resources/config.json";

/** Tried with this game; used online when the version list names none or cannot be read. The same release as the copy in mapmoor/ */
export const MapmoorPin: ReleaseRef = {commit: 'c965ee74aa6a7addff1bbceece43f2ded69ddd00', build: '283ab590307f42c9'};

/** The text of the bundled copy, see webpack.config.js */
const local: string = require('../../../../mapmoor/mapmoor.js');

/** The map's worker, which can be started again (MapWorker.ts) */
export type MapCodeWorker = WorkerLike & {restart(): void};

/**
 * The online release, or the bundled copy when that does not come; the same one here and in all workers.
 * `?mapmoor=local` stays with the copy.
 *
 * A worker that has not answered yet is waited for: on a busy computer that takes long (#1498). Only what is really wrong
 * fails, and then all is tried again with new workers, after longer each time (`mapCode` in config.json).
 * @param more for tests
 */
export default async function loadMapCode(workers: MapCodeWorker[],
	more: Partial<LoadOptions<typeof MapmoorNeeds[number]>> = {}): Promise<void> {
	const {listSeconds, onlineSeconds, retryAfterSeconds} = config.mapCode;
	const {api, source, commit, build, onlineError, times} = await loadMapmoor({
		channel: 'tiecuo',
		needs: MapmoorNeeds,
		local,
		pin: MapmoorPin,
		workers,
		localOnly: new URLSearchParams(location.search).get('mapmoor') === 'local',
		// No tile is made meanwhile. Without the list the pin is as good, and without that the copy
		versionsTimeoutMs: listSeconds * 1000,
		timeoutMs: onlineSeconds * 1000,
		waitForWorkers: true,
		retryWaitsMs: retryAfterSeconds.map(seconds => seconds * 1000),
		newWorkers: () => {
			workers.forEach(worker => worker.restart());

			return workers;
		},
		...more
	});

	setMapmoor(api);
	(globalThis as {mapmoorSource?: string}).mapmoorSource = commit ?? source;
	console.info('Mapmoor source:', commit ?? source, build, `${Math.round(times.totalMs)} ms`, onlineError ?? '');
}
