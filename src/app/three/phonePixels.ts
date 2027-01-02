// How much finer a phone may draw than its picture quality says, when there is time to spare (#1464). The numbers are `phonePixels`
// in src/resources/config.json, see docs/tuning.md. The judging is partmoor's `resolution`; it is not in partmoorLocal.ts, so it always
// comes with the game
import '../../../partmoor/smooth/resolution.js';
import * as all from "~/resources/config.json";
import type {DeviceClass} from "~/app/device";

type Phone = Exclude<DeviceClass, 'computer'>;

/** What may be told. Anything else, and anything that is no number, is as partmoor has it */
const Names = ['max', 'blindMax', 'step', 'upAfter', 'downAfter', 'room', 'full', 'busy', 'tries'] as const;

export type PhonePixels = Partial<Record<typeof Names[number], number>>;

export function readPhonePixels(told: any, of: Phone): PhonePixels {
	const line = Object.fromEntries(Names.filter(name => Number.isFinite(told?.[of]?.[name])).map(name => [name, told[of][name]]));

	// without a line nothing is added
	return {max: 0, ...line};
}

/** Pixels along each side that are never gone over, whatever is told: those of the screen as the game sees it */
const Most = 1;

/** `?pixels=0.85` fixes them on a phone, to compare; null without */
export function readFixedPixels(search: string): number | null {
	const value = Number(new URLSearchParams(search).get('pixels'));

	return value >= 0.3 && value <= Most ? value : null;
}

export const FixedPixels = readFixedPixels(typeof location === 'undefined' ? '' : location.search);

export const createPhonePixels = (of: DeviceClass, base: number): ReturnType<typeof Partmoor.createResolution> | null =>
	of === 'computer' ? null : Partmoor.createResolution({...readPhonePixels((all as any).phonePixels, of), base});
