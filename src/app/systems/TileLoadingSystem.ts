import {isIslandShown} from "~/lib/scenery/island";
import {wantsTrain} from "~/lib/scenery/train";
import Menu from "~/app/menu/menuState";
import System from "../System";
import MapWorkerSystem from "./MapWorkerSystem";
import Tile3DBuffers from "~/lib/tile-processing/tile3d/buffers/Tile3DBuffers";
import Config from "~/app/Config";
import MapWorker from "~/app/world/worker/MapWorker";
import TileSystem from "~/app/systems/TileSystem";
import Vec2 from "~/lib/math/Vec2";
import {getFootbridgeRules, getRoadBridgeRules} from "~/app/world/bridgeRules";
import getStairRules from "~/app/world/stairRules";
import hasKerbPaint from "~/app/world/kerbPaint";
import hasFilledWoods, {hasForestTypes} from "~/app/world/filledWoods";
import getBarrierRoomRules from "~/app/world/barrierRoomRules";
import getVillageRoadRules from "~/app/world/villageRoadRules";
import getFittingRules from "~/app/world/fittings/fittingRules";
import ModelLibrary from "~/app/world/ModelLibrary";
import {getGroundChoices} from "~/lib/tile-processing/tile3d/groundMaterials";
import {getOwnMapInfo} from "~/lib/tile-processing/vector/providers/fetchVectorTile";
import {getTownLand} from "~/app/terrain/islandLand";
import config from "~/resources/config.json";

export interface OverpassEndpoint {
	url: string;
	isEnabled: boolean;
	isUserDefined: boolean;
}

export default class TileLoadingSystem extends System {
	private readonly overpassEndpointsDefault: OverpassEndpoint[] = [];
	public overpassEndpoints: OverpassEndpoint[] = [];

	public constructor() {
		super();

		for (const {url, isEnabled} of Config.OverpassEndpoints) {
			const endpoint: OverpassEndpoint = {
				url: url,
				isEnabled: isEnabled,
				isUserDefined: false
			};

			this.overpassEndpointsDefault.push(endpoint);
		}

		try {
			const lsEndpoints = JSON.parse(localStorage.getItem('overpassEndpoints'));

			if (Array.isArray(lsEndpoints)) {
				for (const endpoint of lsEndpoints) {
					// A default server of an older version that is no longer a default stays dropped (#80);
					// only servers the user added themselves are kept as they were
					if (!endpoint.isUserDefined &&
						!this.overpassEndpointsDefault.some(e => e.url === String(endpoint.url))) {
						continue;
					}

					this.overpassEndpoints.push({
						url: String(endpoint.url),
						isEnabled: Boolean(endpoint.isEnabled),
						isUserDefined: Boolean(endpoint.isUserDefined),
					});
				}
			}
		} catch (e) {
			console.error(e);
		}

		for (const endpoint of this.overpassEndpointsDefault) {
			if (!this.overpassEndpoints.some(e => e.url === endpoint.url)) {
				this.overpassEndpoints.push(endpoint);
			}
		}
	}

	public postInit(): void {

	}

	public async fetchTilesTimestamp(): Promise<Date> {
		const ownMap = await getOwnMapInfo();

		return ownMap ? new Date(ownMap.timestamp) : null;
	}

	public setOverpassEndpoints(endpoints: OverpassEndpoint[]): void {
		this.overpassEndpoints = endpoints;
		localStorage.setItem('overpassEndpoints', JSON.stringify(endpoints));
	}

	public resetOverpassEndpoints(): void {
		this.overpassEndpoints = this.overpassEndpointsDefault;
	}

	private getNextOverpassEndpoint(): string {
		const urls = this.overpassEndpoints
			.filter(endpoint => endpoint.isEnabled)
			.map(endpoint => endpoint.url);

		if (urls.length === 0) {
			return null;
		}

		return urls[Math.floor(Math.random() * urls.length)];
	}

	public update(deltaTime: number): void {
		const mapWorkerSystem = this.systemManager.getSystem(MapWorkerSystem);
		const tileSystem = this.systemManager.getSystem(TileSystem);

		const queuedTile = tileSystem.getNextTileToLoad();
		const worker = mapWorkerSystem.getFreeWorker();
		const overpassEndpoint = this.getNextOverpassEndpoint();

		if (queuedTile && worker && overpassEndpoint) {
			this.loadTile({
				tile: queuedTile.position,
				onBeforeLoad: queuedTile.onBeforeLoad,
				onLoad: queuedTile.onLoad,
				worker: worker,
				overpassEndpoint: overpassEndpoint,
				isTerrainHeightEnabled: tileSystem.enableTerrainHeight
			});
		}
	}

	private async loadTile(
		{
			tile,
			onBeforeLoad,
			onLoad,
			worker,
			overpassEndpoint,
			isTerrainHeightEnabled
		}: {
			tile: Vec2;
			onBeforeLoad: () => Promise<any>;
			onLoad: (buffers: Tile3DBuffers) => void;
			worker: MapWorker;
			overpassEndpoint: string;
			isTerrainHeightEnabled: boolean;
		}
	): Promise<void> {
		// Taken before waiting for the heights, or every tile asked for meanwhile lines up behind this same worker
		worker.queueLength++;

		try {
			// The config says which objects have a ground material of their own
			await Promise.all([onBeforeLoad(), ModelLibrary.tuned, this.systemManager.getSystem(MapWorkerSystem).ready]);
		} catch (error) {
			console.error(`Failed to prepare tile ${tile.x},${tile.y}`, error);
			worker.queueLength--;
			onLoad(null);
			return;
		}

		worker.requestTile(tile.x, tile.y, {
			overpassEndpoint: overpassEndpoint,
			isTerrainHeightEnabled: isTerrainHeightEnabled,
			hasEarthworks: isTerrainHeightEnabled,
			isForestDense: true,
			hasIsland: isIslandShown(),
			townLand: getTownLand(tile.x, tile.y),
			hasTrain: wantsTrain(location.search),
			// where the train is driven, and only there, the rail under it goes
			...(wantsTrain(location.search) && Menu.mode === 'relax' && !isIslandShown() ?
				{trainLine: new URL('./train/line.json', location.href).href} : {}),
			groundChoices: getGroundChoices(),
			streetTrees: config.streetTrees,
			villageRoads: getVillageRoadRules(location.search),
			barrierRoom: getBarrierRoomRules(location.search),
			stairs: getStairRules(location.search),
			filledWoods: hasFilledWoods(location.search),
			forestTypes: hasForestTypes(location.search),
			kerbPaint: hasKerbPaint(location.search),
			fittings: getFittingRules(location.search),
			...(isTerrainHeightEnabled ? {
				roadBridges: getRoadBridgeRules(location.search), footbridges: getFootbridgeRules(location.search)
			} : {roadBridges: null, footbridges: null})
		}).then(result => {
			onLoad(result);
		}, error => {
			console.error(`Failed to load tile ${tile.x},${tile.y}`, error);
			onLoad(null);
		});
	}
}
