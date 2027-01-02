import type {BridgeRules, FootbridgeRules} from "../../../mapmoor/bridges";
import {getApartWays, getOwnWays} from "~/lib/scenery/landmarks";
import config from "~/resources/config.json";

/** What the address says, else what is usual: `?name=0` is off */
export const isOn = (search: string, name: string, usual: boolean): boolean => {
	const asked = new URLSearchParams(search).get(name);

	return asked === null ? usual : asked !== '0';
};

/** Of the bridges for cars (#686), or null without them: `bridges.on` of config.json, `?bridges=0` in the address */
export function getRoadBridgeRules(search: string): BridgeRules & {pierEvery: number} | null {
	// Freeways are smooth and have shoulders: then somebody has to put their barriers there too (three/highways.ts)
	return isOn(search, 'bridges', config.bridges.on) ?
		{...config.bridges, own: getOwnWays(search), apart: getApartWays(search), ...getHighwayRules(search) && {motorways: {}}} : null;
}

/** Of the national freeways (#1440): barriers, shoulders, signs and lamps, or null without them: `highways.on` of config.json, `?highways=0` in the
 * address. `lampsBurn`, `?highwaylamps`: their lamps have power although those of the streets have none */
export function getHighwayRules(search: string): typeof config.highways | null {
	const {lampsBurn, ...rules} = config.highways;

	return isOn(search, 'highways', rules.on) ? {...rules, lampsBurn: isOn(search, 'highwaylamps', lampsBurn)} : null;
}

/** Of the bridges for people (#1160), or null without them: `bridges.foot.on` of config.json, `?footbridges=0` in the address */
export function getFootbridgeRules(search: string): FootbridgeRules & {pierEvery: number; postEvery: number} | null {
	return isOn(search, 'footbridges', config.bridges.foot.on) ? {...config.bridges.foot, own: getOwnWays(search), apart: getApartWays(search)} : null;
}
