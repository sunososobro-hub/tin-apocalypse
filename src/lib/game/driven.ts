// Does somebody sit in the cars and on the scooters of the roads (#1460)? Everybody who wants to know asks here, by way of
// `StreetSystem.isTraffic`. It says nothing about people on foot, the story or the saves: that is `nobodyAlive`.
import {DAY} from "../../street/story";
import type {GameMode} from "./mode";
import {nobodyAlive, Tuning} from "./tuning";

/**
 * The scenery mode has no outbreak: its traffic runs unless `tuning.traffic.relaxDriven` is 0, whatever day a zombie game in
 * the same browser has come to. Everywhere else it stops for good on the second day, and never ran where nobody is alive (#499)
 * @param storyTime seconds since the outbreak
 */
export const isDriven = (mode: GameMode, storyTime: number): boolean =>
	mode === 'relax' && Tuning.traffic.relaxDriven === 1 || storyTime < DAY && !nobodyAlive();

/** Of the vehicles `tuning.traffic` asks for, how many there are: fewer on a phone in the scenery mode, all of them everywhere else */
export const getTrafficShare = (mode: GameMode, isPhone: boolean): number =>
	isPhone && mode === 'relax' && Tuning.traffic.relaxDriven === 1 ? Tuning.traffic.relaxPhoneShare : 1;
