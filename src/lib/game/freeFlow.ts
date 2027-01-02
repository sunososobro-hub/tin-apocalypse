// How one drives where nobody stops at a line (#1439): on motorways and their ramps, and wherever roads part or join as they do there.
// As fast as the road allows and no nearer to the one ahead than one can brake; whoever comes onto a lane that others drive on waits
// for room between them. Which lanes there are is laneTraffic.ts. Pure numbers: no drawing. Every number here is 估, a guess.
// 自己寫 freeFlow：partmoor 沒有車流零件，這裡接的是這款遊戲的車種和車道
import type {DriverState, Track} from './laneTraffic';
import type {Obstacles} from './roadObstacles';
import {CarKinds} from './cars';
import {getCruise, getForesight, getSafeSpeed} from './highway';
import {getWay, project} from './roadObstacles';
import {Speed, StopGap, Vehicle} from './traffic';
import {Tuning} from './tuning';

/** A way through a place where roads part or join, as one line: it may be several pieces, where a bridge begins. Meters */
export interface FreeWay {
	points: [number, number][];
	length: number;
	/** It comes onto a lane that others drive on */
	givesWay: boolean;
	/** It leaves the main road */
	leaves: boolean;
	/** All ways through the same place */
	all: FreeWay[];
	from: Track;
	to: Track;
	/** The others that come too near to this one; null until somebody asks */
	meetings: Meeting[] | null;
}

/** Where two ways are too near to each other for two vehicles side by side */
interface Meeting {
	other: FreeWay;
	/** They begin on the same lane, end on the same one, or cross */
	kind: 'part' | 'join' | 'cross';
	/** What is at `s` on the other one is at `s + offset` on this one */
	offset: number;
	/** On this one, and on the other */
	from: number;
	to: number;
	theirEnd: number;
}

/** Somebody on a way, or on the road to it */
export interface Rider {
	vehicle: Vehicle;
	/** Meters of its middle along the way: below 0 before it */
	s: number;
	half: number;
	speed: number;
	/** How fast it would like to go there */
	cruise: number;
	/** It drives through for certain; false for who waits for room */
	isIn: boolean;
	/** Seconds it has crept along in a queue */
	queued: number;
	/** Whom it lets by: it goes behind them, wherever they are now. Undefined for who did not have to ask */
	after?: Set<Vehicle>;
	letsIn?: Favour | null;
}

/** Somebody stops for who has waited for long, before the place on its way where the two would meet */
export interface Favour {
	vehicle: Vehicle;
	/** The way of who waits, and its own */
	way: FreeWay;
	other: FreeWay;
	/** Meters along its own */
	end: number;
}

/** What is asked of the traffic on lanes */
interface Roads {
	/** Nobody sees who drives off at the end of it */
	isWayOff(track: Track): boolean;
	getState(vehicle: Vehicle): DriverState;
}

/** m/s² */
const Pull = 2.5;
/** So much of the full brake is used where one knows beforehand, for a slower road */
const Gently = 0.4;
/** Nobody brakes harder than so many times `motorwayBrake` for who is about to come onto the lane: that one has asked for room */
const HardBrake = 1.6;
/** Meters from middle to middle: nearer ones would touch, a truck beside a car that turns. Side by side on lanes that are narrower they do not */
const LeastGap = 2.8;
const LaneShare = 0.93;
/** Meters: who stands at the line has not driven over it */
const OverLine = 0.5;
/** Meters between the places where two ways are measured */
const Step = 2;
/** Who walks up to one that hardly moves can get in: m/s, and meters to the side */
const Crawl = 2;
const HoldAside = 3;
/** Meters to the side of the middle of a vehicle where it stops for somebody */
const PersonRoom = 2;
/** Of the room one keeps behind another, what is enough to get in before or behind it; and after so many seconds of waiting */
const EnoughRoom = 0.6;
const LeastRoom = 0.3;
const Patience = 6;
/** Seconds: who has waited for so long at the end of a ramp is let in by somebody on the lane who can stop with this, m/s² */
const Courtesy = 3;
const KindBrake = 3;
/** Meters before the line from which on it is asked for */
const NearLine = 12;
/** Seconds: nobody who has found room stands for so long unless something has come between */
const Stuck = 2;

/** Metres up for each metre on such a road */
const SteepestAlong = 0.12;
const SteepestAcross = 0.06;

/** Is it driven this way: a motorway, a ramp, or a way through a place without lines */
export const isFlowing = ({road, free}: Track): boolean => !!road.highway || free !== undefined;

/**
 * The height under a wheel on a deck of a motorway: no steeper than such a road is. Beside the railing, or where a ramp joins, the wheel
 * may be over the end of another deck, higher or lower, and the vehicle would stand on two wheels
 * @param under height of the deck under its middle
 * @param ahead and to the side: how far the wheel is from there, as the heights are measured
 */
export function keepLevel(height: number, under: number, ahead: number, aside: number): number {
	const most = Math.abs(ahead) * SteepestAlong + Math.abs(aside) * SteepestAcross;

	return Math.max(under - most, Math.min(under + most, height));
}

/** m/s for this one on that piece of road, so many meters along it */
function getPace(track: Track, vehicle: Vehicle, s: number): number {
	const {road, free, way, pace} = track;
	const on = (one: Track): number => one.road.highway ? getCruise(one.road.highway, vehicle) : Speed;

	if (!free) {
		return way ? pace : on(track);
	}

	const [before, after] = [on(free.way.from), on(free.way.to)];

	// slower towards the end of it, for the ramp; faster from the start
	return Math.min(Math.max(before, after), ease(after, free.way.length - free.at - Math.max(0, s)));
}

/** The most one may go so far before a place where one has to go `pace` */
const ease = (pace: number, meters: number): number => Math.sqrt(pace * pace + 2 * Gently * Tuning.traffic.motorwayBrake * Math.max(0, meters));

/** Seconds until one is so many meters on, and how fast one goes there */
function getArrival(meters: number, speed: number, cruise: number): [seconds: number, speed: number] {
	const top = Math.max(speed, cruise);
	const run = (top * top - speed * speed) / (2 * Pull);

	if (meters <= run) {
		const there = Math.sqrt(speed * speed + 2 * Pull * Math.max(0, meters));

		return [(there - speed) / Pull, there];
	}

	return [(top - speed) / Pull + (meters - run) / Math.max(0.1, top), top];
}

/** How far one gets in that time */
function getRun(seconds: number, speed: number, cruise: number): number {
	const pulling = Math.min(seconds, Math.max(0, cruise - speed) / Pull);

	return speed * seconds + Pull * pulling * pulling / 2 + Pull * pulling * (seconds - pulling);
}

/** Where a line is after so many meters */
function getPlace(points: [number, number][], meters: number, scale: number): [number, number] {
	let rest = meters * scale;

	for (let i = 1; ; i++) {
		const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
		const length = Math.hypot(bx - ax, bz - az);

		if (rest <= length || i === points.length - 1) {
			const [dx, dz] = getWay(points[i - 1], points[i]);
			const on = Math.min(rest, length);

			return [ax + dx * on, az + dz * on];
		}

		rest -= length;
	}
}

/** All ways of the same place that are too near to this one somewhere */
export function getMeetings(way: FreeWay, scale: number): Meeting[] {
	const steps = Math.max(1, Math.ceil(way.length / Step));
	const places = Array.from({length: steps + 1}, (_, i) => i / steps * way.length);

	return way.all.filter(other => other !== way).flatMap((other): Meeting[] => {
		const gap = Math.min(LeastGap * scale, (way.to.road.half + other.to.road.half) * LaneShare, (way.from.road.half + other.from.road.half) * LaneShare);
		const near = places.map(s => {
			const {along, off} = project(other.points, ...getPlace(way.points, s, scale));

			return {s, theirs: along / scale, isNear: off < gap};
		});

		if (other.from === way.from) {
			const end = near.find(({isNear}) => !isNear) ?? near[steps];

			return [{other, kind: 'part', offset: 0, from: 0, to: end.s, theirEnd: end.theirs}];
		}

		if (other.to === way.to) {
			const start = near[near.reduce((last, {isNear}, i) => isNear ? last : i + 1, 0)] ?? near[steps];

			return [{other, kind: 'join', offset: way.length - other.length, from: start.s, to: way.length, theirEnd: Infinity}];
		}

		const close = near.filter(({isNear}) => isNear);

		return close.length === 0 ? [] : [{
			other, kind: 'cross', offset: close[0].s - close[0].theirs, from: close[0].s, to: close[close.length - 1].s, theirEnd: close[close.length - 1].theirs
		}];
	});
}

export default class FreeFlow {
	/** Everybody on a way, or about to come there, as they were when this step began */
	private riders: Map<FreeWay, Rider[]> = new Map();

	public constructor(private readonly roads: Roads) {
	}

	/** Meters that somebody has to know of the way ahead: to stop, and for others to see where it goes */
	public static getForesight(speed: number): number {
		return getForesight(speed) + 90;
	}

	/** Before a step: `drivers` are all that drive this way, with their routes planned */
	public watch(drivers: readonly {track: Track; vehicle: Vehicle}[], scale: number): void {
		this.riders = new Map();

		for (const {track, vehicle} of drivers) {
			const state = this.roads.getState(vehicle);
			const {speed, admitted, waited, queued = 0} = state;

			// that one is in, or has gone another way
			if (state.letsIn && (this.roads.getState(state.letsIn.vehicle).admitted.has(state.letsIn.way) || !state.letsIn.way.from.vehicles.includes(state.letsIn.vehicle))) {
				state.letsIn = null;
			}

			// three may each wait for the next one: then whoever is ahead goes first
			if (waited > Stuck) {
				admitted.forEach(after => after.clear());
			}

			const {letsIn} = state;
			const half = vehicle.length / 2;
			const add = ({way}: Track['free'], s: number, piece: Track): void => {
				if (!this.riders.has(way)) {
					this.riders.set(way, []);
				}

				this.riders.get(way).push({
					vehicle, s, half, speed, queued, after: admitted.get(way), letsIn: letsIn?.other === way ? letsIn : null, cruise: Math.max(getPace(piece, vehicle, 0), getPace(way.to, vehicle, 0)), isIn: !way.givesWay || s > -half + OverLine || admitted.has(way)
				});
			};
			/** From its middle to where the piece begins */
			let start = -vehicle.s;

			for (const piece of [track, ...vehicle.route.ahead] as Track[]) {
				if (piece.free && (piece === track || piece.free.at === 0)) {
					add(piece.free, piece.free.at - start, piece);
				}

				start += piece.length;
			}

			start = -vehicle.s;

			// its rear may still be there
			for (const piece of vehicle.route.behind as Track[]) {
				if (start < -half) {
					break;
				}

				start -= piece.length;

				if (piece.free && piece.free.way !== track.free?.way) {
					add(piece.free, piece.free.at - start, piece);
				}
			}
		}

		this.askForRoom(scale);
	}

	/** How fast somebody goes in this step, m/s */
	public getSpeed(track: Track, vehicle: Vehicle, seconds: number, scale: number, obstacles: Map<Track, Obstacles>): number {
		const state = this.roads.getState(vehicle);
		const {speed} = state;
		const half = vehicle.length / 2;
		const wide = CarKinds[vehicle.kind]?.width / 2;
		const foresight = getForesight(speed);
		const pieces = [track, ...vehicle.route.ahead] as Track[];
		let most = getPace(track, vehicle, vehicle.s);
		/** What is surely there, and who is about to come onto the lane */
		let [room, politeMost, politeRoom] = [Infinity, Infinity, Infinity];
		const stopFor = (meters: number, ahead: number = 0): void => {
			most = Math.min(most, getSafeSpeed(meters, ahead));
			room = Math.min(room, Math.max(0, meters));
		};
		/** From the middle of the vehicle to where the piece begins */
		let start = -vehicle.s;
		let isLed = false;

		for (let i = 0; i < pieces.length && start < foresight; i++) {
			const piece = pieces[i];

			if (i > 0) {
				if (piece.isOpen === false) {
					stopFor(start - half);
					break;
				}

				most = Math.min(most, ease(getPace(piece, vehicle, 0), start));
			}

			if (piece.free) {
				const {way, at} = piece.free;

				if (i > 0 && at === 0 && way.givesWay && !state.admitted.has(way)) {
					const after = this.findRoom(way, start, vehicle, state, scale);

					if (after) {
						state.admitted.set(way, after);
					} else {
						// the front stands where the other lane is still clear
						stopFor(start - half);
						break;
					}
				}

				if (state.letsIn?.other === way) {
					const meters = Math.max(0, start - at + state.letsIn.end - half);

					politeMost = Math.min(politeMost, Math.sqrt(2 * KindBrake * meters));
					politeRoom = Math.min(politeRoom, meters);
				}

				if (i === 0 || at === 0) {
					this.follow(way, start - at, vehicle, scale, (meters, ahead) => {
						politeMost = Math.min(politeMost, getSafeSpeed(meters, ahead));
						politeRoom = Math.min(politeRoom, Math.max(0, meters));
					});
				}
			}

			if (!isLed) {
				let first: Vehicle = null;

				for (const other of piece.vehicles) {
					if (other !== vehicle && start + other.s > 0 && (!first || other.s < first.s)) {
						first = other;
					}
				}

				if (first) {
					stopFor(start + first.s - half - first.length / 2 - StopGap, this.roads.getState(first)?.speed ?? 0);
					isLed = true;
				}
			}

			const {persons = [], others = []} = obstacles.get(piece) ?? {};

			for (const {s, aside} of persons) {
				const [ahead, off] = [start + s, Math.abs(aside)];

				if (ahead > 0 && off < PersonRoom) {
					stopFor(ahead - half - StopGap);
				} else if (speed < Crawl && Math.abs(ahead) < half + 1 && off < HoldAside) {
					// somebody walking up to its side: it waits, to be got into (#309)
					stopFor(0);
				}
			}

			for (const {s, aside, long, wide: other, speed: theirs} of others) {
				if (start + s > 0 && Math.abs(aside) < wide + other + 0.2) {
					stopFor(start + s - half - long - StopGap, theirs);
				}
			}

			start += piece.length;

			if (piece.next.length === 0 && !this.roads.isWayOff(piece)) {
				// it leads nowhere, or to what has not come yet
				stopFor(start - half);
			}
		}

		const free = Math.min(speed + Pull * seconds, most, room / Math.max(seconds, 1e-3));
		const polite = Math.max(speed - HardBrake * Tuning.traffic.motorwayBrake * seconds, Math.min(politeMost, politeRoom / Math.max(seconds, 1e-3)));

		return Math.max(0, Math.min(free, polite));
	}

	/** Behind whoever is ahead on another way, where the two are too near to each other */
	private follow(way: FreeWay, start: number, vehicle: Vehicle, scale: number, stopFor: (meters: number, ahead: number) => void): void {
		const half = vehicle.length / 2;

		const after = this.roads.getState(vehicle).admitted.get(way);

		way.meetings ??= getMeetings(way, scale);

		for (const {other, kind, offset, from, to, theirEnd} of way.meetings) {
			// both have passed the place
			if (kind !== 'join' && start + to < -half) {
				continue;
			}

			for (const rider of this.riders.get(other) ?? []) {
				if (rider.vehicle === vehicle || !rider.isIn || rider.s - rider.half >= theirEnd || kind === 'part' && rider.s <= 0 || rider.after?.has(vehicle)) {
					continue;
				}

				const at = start + rider.s + offset;
				const room = at - half - rider.half - StopGap;

				if (after?.has(rider.vehicle)) {
					// it has not come by yet: not before it has
					stopFor(Math.max(room, start + from - half), room > 0 ? rider.speed : 0);
				} else if (at > 0 || at === 0 && rider.vehicle.rider > vehicle.rider) {
					stopFor(room, rider.speed);
				}
			}
		}
	}

	/** Who stands at the end of a ramp for long is let in: on each lane it comes near to one stops before the place where they would meet */
	private askForRoom(scale: number): void {
		for (const [way, riders] of this.riders) {
			const first = way.givesWay && riders.filter(({isIn, queued, s, half}) => !isIn && queued > Courtesy && s > -half - NearLine).sort((a, b) => b.s - a.s)[0];

			if (!first) {
				continue;
			}

			way.meetings ??= getMeetings(way, scale);

			for (const {other, kind, offset, from} of way.meetings) {
				const theirs = kind === 'join' && !other.givesWay ? this.riders.get(other) ?? [] : [];

				if (theirs.some(({letsIn}) => letsIn?.vehicle === first.vehicle)) {
					continue;
				}

				const room = ({s, half}: Rider): number => from - offset - s - half;
				const [nearest] = theirs.filter(one => !one.letsIn && room(one) > one.speed ** 2 / (2 * KindBrake)).sort((a, b) => b.s - a.s);

				if (nearest) {
					nearest.letsIn = this.roads.getState(nearest.vehicle).letsIn = {vehicle: first.vehicle, way, other, end: from - offset};
				}
			}
		}
	}

	/**
	 * Would it get between those on the lane it comes onto, at the speed it has by then, without anybody having to brake hard
	 * @returns whom it has to let by first; null where there is no room
	 */
	private findRoom(way: FreeWay, start: number, vehicle: Vehicle, state: DriverState, scale: number): Set<Vehicle> | null {
		const {motorwayBrake: brake, motorwayGap: wait} = Tuning.traffic;
		const half = vehicle.length / 2;
		const share = state.waited > Patience ? LeastRoom : EnoughRoom;
		const giving = state.waited > Patience ? brake : Gently * brake;
		const cruise = getPace(way.to, vehicle, 0);
		const after = new Set<Vehicle>();

		way.meetings ??= getMeetings(way, scale);

		/** Meters from who stops for it to the end of the way. Nobody gets by: whoever has farther to go stands behind */
		const held = Math.min(...way.meetings.flatMap(({other}) => (this.riders.get(other) ?? []).filter(({letsIn}) => letsIn?.vehicle === vehicle).map(({s}) => other.length - s)));

		const isClear = way.meetings.every(({other, kind, offset, from, theirEnd}) => {
			if (kind === 'part') {
				return true;
			}

			const [seconds, speed] = getArrival(start + from - half, state.speed, cruise);

			return (this.riders.get(other) ?? []).every(rider => {
				if (rider.vehicle === vehicle || !rider.isIn ||
					kind === 'join' && other.length - rider.s >= held && rider.s + rider.half <= from - offset + OverLine) {
					return true;
				}

				// from its own middle, when its front comes to where they are near, to the middle of the other one: at the least and at the most
				const now = rider.s + offset - (from - half);
				const [near, far] = [now + rider.speed * seconds, now + getRun(seconds, rider.speed, rider.cruise)];
				const body = half + rider.half + StopGap;

				if (rider.s + rider.speed * seconds - rider.half > theirEnd) {
					return true;
				}

				if (near > 0) {
					after.add(rider.vehicle);

					return near - body >= share * Math.max(0, speed * wait + (speed * speed - rider.speed * rider.speed) / (2 * brake));
				}

				return !rider.after?.has(vehicle) && -far - body >= share * rider.speed * wait + Math.max(0, rider.speed - speed) ** 2 / (2 * (giving + Pull));
			});
		});

		return isClear ? after : null;
	}
}
