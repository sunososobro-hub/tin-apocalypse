import type {BarrierRoomRules} from "../../../mapmoor/roads";
import * as config from "~/resources/config.json";

/** How far walls, fences and hedges keep off the roads (mapmoor#195): `barrierRoom` of config.json, in meters. `?barriers=0` in the address: where the map has them, to compare */
export default function getBarrierRoomRules(search: string): Partial<BarrierRoomRules> | null {
	return new URLSearchParams(search).get('barriers') === '0' ? null : config.barrierRoom;
}
