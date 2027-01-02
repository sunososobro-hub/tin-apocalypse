import Vec2 from "~/lib/math/Vec2";
import {WorkerMessage} from "~/app/world/worker/WorkerMessage";
import Tile3DBuffers from "~/lib/tile-processing/tile3d/buffers/Tile3DBuffers";
import type {BridgeRules, FootbridgeRules} from "../../../../mapmoor/bridges";
import type {GroundChoices} from "~/lib/tile-processing/tile3d/groundMaterials";
import type {FittingRules, TileFittings} from "~/lib/tile-processing/tile3d/fittings";
import type {VillageRoadRules} from "~/lib/tile-processing/tile3d/villageRoads";
import type {StreetTreeRules} from "~/lib/tile-processing/tile3d/streetTrees";
import type {BarrierRoomRules, StairRules} from "../../../../mapmoor/roads";

export interface TileRequestParams {
	overpassEndpoint: string;
	isTerrainHeightEnabled: boolean;
	/** Roads are cut into the land */
	hasEarthworks: boolean;
	isForestDense: boolean;
	/** The scenery mode: there is an island east of 小琉球 (#1031) */
	hasIsland: boolean;
	/** The ground of its town, for the tiles that have it (#1194) */
	townLand?: (ArrayBuffer | null)[];
	/** The scenery train is asked for: its stations take the place of the map's buildings there (#1163) */
	hasTrain?: boolean;
	/** Address of the line of the scenery train, where it is driven: the map's rail along it is left out (#1163) */
	trainLine?: string;
	/** Objects with a ground material of their own, from the config on R2 */
	groundChoices: GroundChoices;
	/** Null where roads and paths over a bridge stay on the ground (`bridgeRules.ts`) */
	roadBridges: BridgeRules | null;
	footbridges: FootbridgeRules | null;
	streetTrees: StreetTreeRules;
	/** Null: every road is one of a town (`villageRoads.ts`) */
	villageRoads: VillageRoadRules | null;
	/** Null: walls and fences stand where the map has them, on a road as well (`barrierRoomRules.ts`) */
	barrierRoom: Partial<BarrierRoomRules> | null;
	/** Null where outdoor stairs are a path on the slope (`stairRules.ts`) */
	stairs: Partial<StairRules> | null;
	/** Woods where the map has nothing and a map of land cover has trees (`filledWoods.ts`) */
	filledWoods: boolean;
	/** What kind of wood grows where (`filledWoods.ts`) */
	forestTypes: boolean;
	/** Red and yellow lines along the roads as a city has mapped them (`kerbPaint.ts`) */
	kerbPaint: boolean;
	/** Null for plain blocks (#1330) */
	fittings: FittingRules | null;
}

/** @param isFine only what the island of the scenery mode knows, NaN elsewhere */
export type GetHeights = (positions: Float64Array, isFine: boolean) => Float64Array;

export default class MapWorker {
	private worker: Worker;
	/** Tiles given to this worker and not finished; the caller counts one up when it picks the worker */
	public queueLength = 0;
	private tilesInProgress: Map<string, {
		resolve: (value: Tile3DBuffers) => void;
		reject: (reason?: any) => void;
	}> = new Map();
	/** Of the tiles that were sent already */
	private readonly fittingsInProgress: Map<string, (fittings: TileFittings | null) => void> = new Map();
	private readonly terrainHeightCallback: GetHeights;

	public constructor(terrainHeightCallback: GetHeights) {
		this.terrainHeightCallback = terrainHeightCallback;
		this.start();
	}

	private start(): void {
		this.worker = new Worker(new URL('./WorkerInstance.ts', import.meta.url));

		this.worker.addEventListener('message', (e: MessageEvent) => this.processMessage(e));
	}

	/** In place of one that did not get the map code. Only before the first tile: what was sent to the old one is gone */
	public restart(): void {
		this.worker.terminate();
		this.start();
	}

	/** For the loader too: a worker whose script breaks says `error` */
	public addEventListener(type: 'error', listener: EventListener): void {
		this.worker.addEventListener(type, listener);
	}

	/** For the loader of the map code, which talks to the worker before the first tile (mapmoorLoad.ts) */
	public postMessage(message: unknown, transfer: Transferable[]): void {
		this.worker.postMessage(message, transfer);
	}

	public async requestTile(x: number, y: number, params: TileRequestParams): Promise<Tile3DBuffers> {
		const promise = new Promise<Tile3DBuffers>((resolve, reject) => {
			this.tilesInProgress.set(`${x},${y}`, {resolve, reject});
		});

		this.sendMessage({
			type: WorkerMessage.ToWorkerType.Start,
			tile: [x, y],
			...params
		});

		return promise;
	}

	private sendMessage(msg: WorkerMessage.ToWorker, transferables: Transferable[] = []): void {
		this.worker.postMessage(msg, transferables);
	}

	private async processMessage(e: MessageEvent): Promise<void> {
		const data = e.data as WorkerMessage.FromWorker;
		const tilePosition = new Vec2(data.tile[0], data.tile[1]);
		const tileInProgress = this.tilesInProgress.get(`${tilePosition.x},${tilePosition.y}`);

		switch (data.type) {
			case WorkerMessage.FromWorkerType.Success:
				this.queueLength--;
				tileInProgress.resolve(data.hasFittings ? {
					...data.payload, fittings: new Promise(resolve => this.fittingsInProgress.set(data.tile.join(), resolve))
				} : data.payload);
				break;
			case WorkerMessage.FromWorkerType.Fittings:
				this.fittingsInProgress.get(data.tile.join())?.(data.payload);
				this.fittingsInProgress.delete(data.tile.join());
				break;
			case WorkerMessage.FromWorkerType.Error:
				this.queueLength--;
				tileInProgress.reject(data.payload);
				break;
			case WorkerMessage.FromWorkerType.RequestHeight:
				const positions = data.payload as Float64Array;
				const heightArray = this.terrainHeightCallback(positions, data.isFine === true);

				this.sendMessage({
					type: WorkerMessage.ToWorkerType.Height,
					tile: [tilePosition.x, tilePosition.y],
					height: heightArray
				}, [heightArray.buffer]);
				break;
		}
	}
}
