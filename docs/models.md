# 屍戰鬼島 模型對照表

左邊是遊戲裡的代號，右邊是模型庫 meshmoor 裡接的檔。盤點日期 2026-12-26。

- 目前遊戲用到 253 項；另有 22 款做好了還沒接（`config.json` 的 `notWired`，改它們的檔遊戲看不到；接上時從 `notWired` 拿掉）。
- **要換模型**：改本倉庫的 `src/resources/config.json`（代號 → 檔案路徑），合進 `main` 就上線，重開遊戲就換，不用改程式。新檔先推上 meshmoor 的 `main`（約一分半自動到 R2），不要直接改 R2。預覽站自動讀最新素材；正式站要等預覽驗收並更新 meshmoor `games/tiecuo/version.json` 的 `ref`，確認該版本已包含遊戲需要的檔案。
- 換了主模型，中、遠距離版（同資料夾的 `_mid`／`_far`）自動跟著換；新模型沒有這一級就用新模型本體。
- 代號找檔、換檔、遠近三級、連不到用備份，算法在 partmoor 的 `assets`，要改去那裡改；這邊 `src/app/world/ModelLibrary.ts` 只有代號表、備份清單和接線（#1388）。換進來的檔素材庫沒有，就用原模型和它的尺寸。
- 代號兩邊要一致：`config.json` 的 `models` 和 `src/resources/modelSlots.json`。先在 `config.json` 加、遊戲還沒接的，要列進 `notWired`；`library.test.ts` 會查。
- 模型的中文名、大類、小類寫在 meshmoor `games/tiecuo/config.json` 的 `info`、`groups`（型錄，#453）；音效清單寫在本倉庫 `config.json` 的 `sounds`。改名、換分類改那裡就好。下表的「是什麼」只是給寫程式的人對照。
- 要換音效：改 `sounds` 裡那一條的 `file`，遊戲重開就換；內建備份仍是原檔。
- 庫裡的內建備份和 meshmoor 是同一個檔；打包出去的 `build/models`、`build/library` 裡的 GLB 是 gzip（同名），讀的時候解開（`src/app/world/unzip.ts`），省下載量（#1194）。
- 腳步（各 4 個）和殭屍低吼、呻吟、屍群（各 3 個）是同一個聲音的幾個版本，隨機輪流（`TAKES`）；音量在 `src/street/sounds.js` 的 `LEVELS`。
- 呼吸聲（`mask_breath`，悶在帽子裡）：多久一次、多大聲在 `src/lib/game/breathing.ts`；呻吟傳多遠在 `sounds.js` 的 `NEAR`。
- 新檔要先在 meshmoor 裡。尺寸或掛點跟原模型不同時，config 寫成物件：`"代號": {"path": "...", "min": [x,y,z], "max": [x,y,z], "sockets": {...}}`，大小和掛點就跟著新模型走；只寫路徑字串則照原模型。這份文件本身不影響遊戲。
- 換駕駛艙（`cockpitCar`）或機車車頭（`cockpitScooter`）不用改程式：眼睛、方向盤、雨刷的位置和轉軸寫在模型的 `extras.sockets`（meshmoor `docs/vehicle-sockets.md`，缺了那邊的檢查不過），遊戲用 `src/app/vehicles/cockpitMounts.ts` 讀；節點名要照舊（#1467）。
- 貼圖、音效、樣品街不在這張表（音效在 `config.json` 的 `sounds`）。
- 看得到模型長相的圖鑑頁：https://tin.jovenven.com/models.html

## 地標（台北101 #462、中正紀念堂 #466、國父紀念館 #468、圓山大飯店 #469，不在 meshmoor）

模型和貼圖不公開：`src/resources/landmarks-enc/` 是加密檔（AES-256-GCM，每檔前 12 bytes 是 IV，後面密文加 tag）。金鑰是 Actions secret `LANDMARK_KEY`（base64，32 bytes），只在 `deploy.yml` 的 build 步驟傳入，前端載入時解密；金鑰會進打包結果，so 哥接受。沒有金鑰（PR 檢查、別人 fork）就照常建置，地圖留原本的建物。清單（位置、基地範圍）在 `src/app/world/landmarks/list.ts`，101 的在 `taipei101.ts`。101 以外的檔案照地圖方向畫：原點在地面正中、+X 東、+Z 南；貼圖用相對路徑 `tex/<名字>.webp`（加密存 `landmarks-enc/tex/`）。明文檔絕不放進任何倉庫、單子或附件。

地標要照圖資的輪廓擺（#509）：本機和 PR 檢查沒有金鑰、看不到地標，站錯地方只有線上看得出來。101 的塔對準圖上的塔身，裙樓由 `fitPodium` 收進圖上購物中心的輪廓；圓山對準主樓、右轉 21.7 度（`drawn` 最後一個參數）。加新的或移動時，先拿輪廓和路面比過。改前改後：`docs/shots/509-landmark-101.jpg`（左改前、右改後）。

地標佔的地（#1459）：`src/app/world/landmarks/outlines.json`，由模型算出來的外框，模型還沒下載就知道，落地一律避開；牆後到、人已經被關在裡面，就移到最近的戶外（`FreeControlsNavigator.leaveLandmark`），走得出去的（台階、屋簷、摩天輪下）不動。新增、移動、轉向或換模型後跑 `node tools/landmark-outlines.mjs`，換了檔沒跑 `outlines.test.ts` 會紅；移動和轉向測不出來，要記得跑。沿線的地標（`src/resources/landmarks/`）一起算，橋沒有外框。

## 地圖上的東西、店面、公共建築（101）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `adColumn` | 廣告柱 | `styles/taiwan/lowpoly/street/ad_pillar.glb` |
| `transmissionTower` | 電塔 | `styles/taiwan/lowpoly/street/transmission_tower.glb` |
| `utilityPole` | 電線杆 | `styles/taiwan/lowpoly/street/utility_pole.glb` |
| `plainPole` | 素面電線杆，村落和鄉間用（mapmoor#162） | `styles/taiwan/lowpoly/street/plain_pole.glb` |
| `plainPoleTransformer` | 同上，有一顆變壓器 | `styles/taiwan/lowpoly/street/plain_pole_transformer.glb` |
| `trafficLight` | 紅綠燈 | `styles/taiwan/lowpoly/street/traffic_light.glb` |
| `wire` | 電線 | `styles/taiwan/lowpoly/street/wire.glb` |
| `suspension_tower` | 吊橋橋塔（#1160，照橋寬和高度拉伸） | `styles/modern/realistic/street/suspension_tower.glb` |
| `steel_cable` | 吊橋的主纜、吊索、斜纜：一段鋼纜拉長 | `styles/modern/realistic/street/steel_cable.glb` |
| `concreteBarrier` | 國道混凝土護欄，一格 4 公尺（#1440） | `styles/modern/realistic/highway/concrete_barrier.glb` |
| `concreteBarrierEnd` | 它的端頭 | `styles/modern/realistic/highway/concrete_barrier_end.glb` |
| `steelGuardrail` | 國道平面路段外側的鋼板護欄，一格 4 公尺 | `styles/modern/realistic/highway/steel_guardrail.glb` |
| `steelGuardrailEnd` | 它的端頭（起點那頭由遊戲鏡射） | `styles/modern/realistic/highway/steel_guardrail_end.glb` |
| `gantryLeg` | 跨路門架的柱子 | `styles/modern/realistic/highway/gantry_leg.glb` |
| `gantryBay` | 門架的橫梁，一格 2 公尺 | `styles/modern/realistic/highway/gantry_bay.glb` |
| `signCantilever` | 單邊懸臂的牌架 | `styles/modern/realistic/highway/sign_cantilever.glb` |
| `signGreenLarge` | 綠底大牌（字由遊戲畫） | `styles/modern/realistic/highway/sign_green_large.glb` |
| `signGreenMedium` | 綠底中牌（出口前 2 公里，懸臂） | `styles/modern/realistic/highway/sign_green_medium.glb` |
| `signGreenExit` | 出口小牌 | `styles/modern/realistic/highway/sign_green_exit.glb` |
| `kilometrePlate` | 里程牌 | `styles/modern/realistic/highway/kilometre_plate.glb` |
| `speedPlate` | 速限圓牌 | `styles/modern/realistic/highway/speed_plate.glb` |
| `highwayLamp` | 國道高桿燈，單臂 | `styles/modern/realistic/highway/highway_lamp.glb` |
| `highwayLampDouble` | 國道高桿燈，雙臂 | `styles/modern/realistic/highway/highway_lamp_double.glb` |
| `trainHead` | 電車車頭（#1327，沿線列車 `?train`） | `styles/modern/realistic/vehicles/rail/metro_head.glb` |
| `trainMiddle` | 電車中間節 | `styles/modern/realistic/vehicles/rail/metro_middle.glb` |
| `trainGangway` | 兩節之間的連通道 | `styles/modern/realistic/vehicles/rail/metro_gangway.glb` |
| `trainHeadCabin` | 電車車內（車頭那節，只有近、中兩級） | `styles/modern/realistic/vehicles/rail/metro_head_cabin.glb` |
| `trainMiddleCabin` | 電車車內（中間節，遊戲只用中級） | `styles/modern/realistic/vehicles/rail/metro_middle_cabin.glb` |
| `hydrant` | 消防栓 | `styles/taiwan/lowpoly/street/hydrant.glb` |
| `bench` | 公園長椅 | `styles/taiwan/lowpoly/street/bench_park.glb` |
| `picnicTable` | 野餐桌 | `styles/taiwan/lowpoly/outdoor/picnic_table.glb` |
| `busStop` | 公車亭 | `styles/taiwan/lowpoly/street/bus_stop.glb` |
| `memorial` | 石碑 | `styles/taiwan/lowpoly/street/stone_stele.glb` |
| `sculpture` | 鋼環雕塑 | `styles/taiwan/lowpoly/street/ring_sculpture.glb` |
| `shrubbery` | 矮樹叢 | `styles/taiwan/lowpoly/street/shrub_cluster.glb` |
| `templeCenser` | 廟口香爐 | `styles/taiwan/realistic/temple/incense_burner_mid.glb` |
| `templeColumnLeft` | 廟口左龍柱 | `styles/taiwan/realistic/temple/dragon_column_left_mid.glb` |
| `templeColumnRight` | 廟口右龍柱 | `styles/taiwan/realistic/temple/dragon_column_mid.glb` |
| `templeLionMale` | 廟口公石獅 | `styles/taiwan/realistic/temple/stone_lion_male_mid.glb` |
| `templeLionFemale` | 廟口母石獅 | `styles/taiwan/realistic/temple/stone_lion_female_mid.glb` |
| `templeLantern` | 廟口石燈 | `styles/taiwan/realistic/temple/stone_lantern_mid.glb` |
| `townColumn` | 廟前紅柱 | `styles/taiwan/lowpoly/temple/column_mid.glb` |
| `townPot` | 廟埕花盆 | `styles/taiwan/lowpoly/nature/flower_pot_large_far.glb` |
| `townCourtTree` | 廟埕大樹 | `styles/taiwan/lowpoly/nature/court_tree_mid.glb` |
| `townPine` | 廟旁松樹 | `styles/taiwan/lowpoly/nature/pine_mid.glb` |
| `townRoundTree` | 廟旁圓樹 | `styles/taiwan/lowpoly/nature/tree_round_mid.glb` |
| `townCherry` | 廟埕櫻花 | `styles/taiwan/lowpoly/nature/cherry_tree_mid.glb` |
| `townRail` | 廟埕石欄 | `styles/taiwan/lowpoly/outdoor/railing_mid.glb` |
| `townBench` | 石椅 | `styles/taiwan/lowpoly/outdoor/bench_stone_mid.glb` |
| `townLantern` | 廟簷燈籠 | `styles/taiwan/lowpoly/lighting/lantern_temple_far.glb` |
| `townHexLantern` | 殿內六角燈 | `styles/taiwan/lowpoly/lighting/hex_lantern_post_far.glb` |
| `townRoundLantern` | 小殿圓燈籠 | `styles/taiwan/lowpoly/lighting/lantern_round_far.glb` |
| `townStreetLantern` | 老街紅燈籠 | `styles/taiwan/lowpoly/lighting/lantern_street_far.glb` |
| `townShopLantern` | 店簷燈籠 | `styles/taiwan/lowpoly/lighting/lantern_shop_far.glb` |
| `townPotStreet` | 老街花盆 | `styles/taiwan/lowpoly/nature/flower_pot_street_far.glb` |
| `townPotShop` | 店口花盆 | `styles/taiwan/lowpoly/nature/flower_pot_shop_far.glb` |
| `townHouseBrick` | 老街磚厝 | `styles/taiwan/lowpoly/buildings/house_brick_old_mid.glb` |
| `townStall` | 老街攤車 | `styles/taiwan/lowpoly/buildings/stall_old_mid.glb` |
| `townStool` | 紅板凳 | `styles/taiwan/lowpoly/outdoor/stool_red_mid.glb` |
| `townTable` | 木方桌 | `styles/taiwan/lowpoly/outdoor/table_wood_mid.glb` |
| `townBanyan` | 老街榕樹 | `styles/taiwan/lowpoly/nature/banyan_far.glb` |
| `townShopTea` | 珍珠茶坊 | `styles/taiwan/lowpoly/buildings/shop_tea.glb` |
| `townShopTeaTall` | 珍珠茶坊（兩層） | `styles/taiwan/lowpoly/buildings/shop_tea_2f.glb` |
| `townShopSweet` | 甜點餅鋪 | `styles/taiwan/lowpoly/buildings/shop_sweet.glb` |
| `townShopNoodle` | 古早味麵店 | `styles/taiwan/lowpoly/buildings/shop_noodle.glb` |
| `townShopNoodleTall` | 古早味麵店（兩層） | `styles/taiwan/lowpoly/buildings/shop_noodle_2f.glb` |
| `townShopFlower` | 花藝小鋪 | `styles/taiwan/lowpoly/buildings/shop_flower.glb` |
| `townShopFlowerTall` | 花藝小鋪（兩層） | `styles/taiwan/lowpoly/buildings/shop_flower_2f.glb` |
| `townShopGeneric` | 雜貨行 | `styles/taiwan/lowpoly/buildings/shop_generic.glb` |
| `townShopBimo` | 筆墨鋪 | `styles/taiwan/lowpoly/buildings/shop_bimo.glb` |
| `townShopJinzhi` | 金紙香燭店 | `styles/taiwan/lowpoly/buildings/shop_jinzhi.glb` |
| `townPavilion` | 溪邊茶亭 | `styles/taiwan/lowpoly/buildings/pavilion_mid.glb` |
| `townRiverLantern` | 茶亭燈籠 | `styles/taiwan/lowpoly/lighting/lantern_riverside_far.glb` |
| `townTelescope` | 投幣望遠鏡 | `styles/taiwan/lowpoly/outdoor/telescope_coin.glb` |
| `townBamboo` | 竹林小道的竹子 | `styles/taiwan/lowpoly/nature/bamboo_far.glb` |
| `townPineFar` | 山坡松樹 | `styles/taiwan/lowpoly/nature/pine_far.glb` |
| `townRoundTreeFar` | 山坡圓樹 | `styles/taiwan/lowpoly/nature/tree_round_far.glb` |
| `townLighthouse` | 港口燈塔 | `styles/taiwan/lowpoly/temple/lighthouse.glb` |
| `townFerry` | 港口渡船 | `styles/taiwan/lowpoly/vehicles/ferry_small.glb` |
| `townMaitreya` | 港邊彌勒佛 | `styles/taiwan/lowpoly/figures/maitreya.glb` |
| `townLionSmall` | 媽祖小廟石獅 | `styles/taiwan/lowpoly/temple/stone_lion_small_mid.glb` |
| `townCedar` | 登山步道的柳杉 | `styles/taiwan/lowpoly/nature/cedar.glb` |
| `townBroadleaf` | 登山步道的闊葉樹 | `styles/taiwan/lowpoly/nature/broadleaf.glb` |
| `townFern` | 登山步道的蕨 | `styles/taiwan/lowpoly/nature/fern.glb` |
| `broom` | 竹掃把 | `styles/taiwan/lowpoly/handheld/broom.glb` |
| `umbrella` | 紅花傘 | `styles/taiwan/lowpoly/handheld/umbrella.glb` |
| `hawk` | 老鷹 | `styles/taiwan/lowpoly/animals/hawk.glb` |
| `dolphin` | 海豚 | `styles/taiwan/lowpoly/animals/dolphin.glb` |
| `puppetHero` | 布袋戲偶：少俠（廟埕戲台，#1194） | `styles/taiwan/lowpoly/festival/puppet_hero_far.glb` |
| `puppetRival` | 布袋戲偶：紅袍對手 | `styles/taiwan/lowpoly/festival/puppet_rival_far.glb` |
| `puppetElder` | 布袋戲偶：丑角 | `styles/taiwan/lowpoly/festival/puppet_elder_far.glb` |
| `townArhatStaff` | 羅漢（持杖） | `styles/taiwan/lowpoly/figures/arhat_stand_staff_broom.glb` |
| `townArhatBowl` | 羅漢（舉缽） | `styles/taiwan/lowpoly/figures/arhat_stand_bowl_up.glb` |
| `townArhatRaft` | 羅漢（渡江） | `styles/taiwan/lowpoly/figures/arhat_stand_raft.glb` |
| `townArhatPagoda` | 羅漢（托塔） | `styles/taiwan/lowpoly/figures/arhat_stand_pagoda.glb` |
| `townArhatEar` | 羅漢（挖耳） | `styles/taiwan/lowpoly/figures/arhat_sit_side_earpick.glb` |
| `townArhatOpen` | 羅漢（開掌） | `styles/taiwan/lowpoly/figures/arhat_sit_lotus_open_hands.glb` |
| `townArhatLeaf` | 羅漢（蕉葉） | `styles/taiwan/lowpoly/figures/arhat_sit_banana_leaf.glb` |
| `townArhatChin` | 羅漢（托腮） | `styles/taiwan/lowpoly/figures/arhat_sit_chin_hand.glb` |
| `townArhatTiger` | 羅漢（伏虎） | `styles/taiwan/lowpoly/figures/arhat_sit_tiger_head.glb` |
| `templeFurnace` | 廟口金爐 | `styles/taiwan/realistic/temple/jinlu_furnace_mid.glb` |
| `templeSlab` | 廟口御路石 | `styles/taiwan/realistic/temple/carved_dragon_slab_mid.glb` |
| `templeRidgeDragons` | 廟頂雙龍 | `styles/taiwan/realistic/temple/ridge_dragons_mid.glb` |
| `greenTurtle` | 綠蠵龜（浮潛） | `styles/taiwan/realistic/nature/green_turtle.glb` |
| `fishButterfly` | 漂浮蝴蝶魚（浮潛，#1314） | `styles/taiwan/realistic/nature/fish_butterfly.glb` |
| `fishSergeant` | 條紋豆娘魚（浮潛，#1314） | `styles/taiwan/realistic/nature/fish_sergeant.glb` |
| `fishParrot` | 綠鸚哥魚（浮潛，#1314） | `styles/taiwan/realistic/nature/fish_parrot.glb` |
| `fishIdol` | 角蝶魚（浮潛，#1314） | `styles/taiwan/realistic/nature/fish_idol.glb` |
| `coralBranch` | 分枝珊瑚（浮潛，#1314） | `styles/taiwan/realistic/nature/coral_branch.glb` |
| `coralTable` | 桌形珊瑚（浮潛，#1314） | `styles/taiwan/realistic/nature/coral_table.glb` |
| `coralBrain` | 腦紋珊瑚（浮潛，#1314） | `styles/taiwan/realistic/nature/coral_brain.glb` |
| `coralSoft` | 軟珊瑚（浮潛，#1314） | `styles/taiwan/realistic/nature/coral_soft.glb` |
| `seagrass` | 泰來藻（海草）（浮潛，#1314） | `styles/taiwan/realistic/nature/seagrass.glb` |
| `sargassum` | 馬尾藻（浮潛，#1314） | `styles/taiwan/realistic/nature/sargassum.glb` |
| `statueSmall` | 小石獅 | `styles/taiwan/lowpoly/temple/stone_lion_small_mid.glb` |
| `statueBig` | 大石獅 | `styles/taiwan/lowpoly/temple/stone_lion_large_mid.glb` |
| `trackedCrane` | 履帶吊車 | `styles/taiwan/lowpoly/machines/crawler_crane.glb` |
| `towerCrane` | 塔式吊車 | `styles/taiwan/lowpoly/machines/tower_crane.glb` |
| `riverRocks` | 河床卵石 | `styles/taiwan/lowpoly/nature/river_rocks_mid.glb` |
| `riverRocksFar` | 河床卵石 | `styles/taiwan/lowpoly/nature/river_rocks_far.glb` |
| `tetrapod` | 消波塊 | `styles/taiwan/lowpoly/nature/tetrapod.glb` |
| `seaRock` | 海岸岩石 | `styles/taiwan/lowpoly/nature/sea_rock_mid.glb` |
| `seaRockFar` | 海岸岩石 | `styles/taiwan/lowpoly/nature/sea_rock_far.glb` |
| `flowerPot` | 大花盆 | `styles/taiwan/lowpoly/nature/flower_pot_large_mid.glb` |
| `windTurbine` | 風力發電機（1 公尺高，遊戲自己放大） | `styles/taiwan/lowpoly/machines/wind_turbine.glb` |
| `steelFloorNet` | 鋼骨樓層（防塵網） | `styles/taiwan/lowpoly/construction/site_floor_net.glb` |
| `steelFloorSlab` | 鋼骨樓層（灌好樓板） | `styles/taiwan/lowpoly/construction/site_floor_slab.glb` |
| `steelFloorFrame` | 鋼骨樓層（只有鋼架） | `styles/taiwan/lowpoly/construction/site_floor_frame.glb` |
| `steelTop` | 鋼骨樓頂 | `styles/taiwan/lowpoly/construction/site_top.glb` |
| `siteFence` | 工地圍籬 | `styles/taiwan/lowpoly/construction/site_fence.glb` |
| `scooter` | 機車 | `styles/taiwan/lowpoly/vehicles/scooter.glb` |
| `helmet` | 安全帽 | `styles/taiwan/lowpoly/handheld/helmet.glb` |
| `cockpitCar` | 汽車駕駛座內裝 | `styles/modern/realistic/vehicles/offroad_cockpit.glb` |
| `handsRide` | 騎車的手（第一人稱） | `styles/modern/realistic/characters/hands_glove_ride.glb` |
| `handsRideZombie` | 騎車的手（當殭屍，第一人稱，#794） | `styles/modern/realistic/characters/hands_zombie_ride.glb` |
| `cockpitScooter` | 機車車頭（第一人稱） | `styles/modern/realistic/vehicles/moto_cockpit.glb` |
| `sportbike` | 重機車身（近、中、遠） | `styles/modern/realistic/vehicles/sportbike.glb` |
| `stoolRed` | 紅板凳 | `styles/taiwan/lowpoly/outdoor/stool_red.glb` |
| `tableWood` | 木桌 | `styles/taiwan/lowpoly/outdoor/table_wood.glb` |
| `storeFrontPlum` | 便利商店（深紫） | `styles/taiwan/lowpoly/street/store_front_plum.glb` |
| `storeFrontBrick` | 便利商店（磚紅） | `styles/taiwan/lowpoly/street/store_front_brick.glb` |
| `drinkShop` | 飲料店 | `styles/taiwan/lowpoly/shops/drink_shop.glb` |
| `breakfastShop` | 早餐店 | `styles/taiwan/lowpoly/shops/breakfast_shop.glb` |
| `coffeeShop` | 咖啡店 | `styles/taiwan/lowpoly/shops/coffee_shop.glb` |
| `fastFoodShop` | 速食店 | `styles/taiwan/lowpoly/shops/fast_food_shop.glb` |
| `hotPotEatery` | 小吃火鍋店 | `styles/taiwan/lowpoly/shops/hot_pot_eatery.glb` |
| `retailShop` | 零售門市 | `styles/taiwan/lowpoly/shops/retail_shop.glb` |
| `supermarket` | 超市 | `styles/taiwan/lowpoly/shops/supermarket.glb` |
| `hypermarket` | 大賣場 | `styles/taiwan/lowpoly/shops/hypermarket.glb` |
| `gasStation` | 加油站 | `styles/taiwan/lowpoly/shops/gas_station.glb` |
| `postOffice` | 郵局 | `styles/taiwan/lowpoly/civic/post_office.glb` |
| `bank` | 銀行 | `styles/taiwan/lowpoly/civic/bank.glb` |
| `trainStation` | 火車站 | `styles/taiwan/lowpoly/civic/train_station.glb` |
| `metroEntrance` | 捷運出入口 | `styles/taiwan/lowpoly/civic/metro_entrance.glb` |
| `platform_gate` | 車站月台門（列車車站，遊戲用 `_mid`、`_far`） | `styles/modern/realistic/fittings/platform_gate.glb` |
| `station_beam_red` | 車站紅橫樑（列車車站，遊戲用 `_mid`、`_far`） | `styles/modern/realistic/interiors/structure/station_beam_red.glb` |
| `window_octagon` | 車站八角窗（列車車站，遊戲用 `_mid`、`_far`） | `styles/modern/realistic/fittings/window_octagon.glb` |
| `platform_bench` | 車站長椅（列車車站，遊戲用 `_mid`、`_far`） | `styles/modern/realistic/furniture/leisure/platform_bench.glb` |
| `info_board_frame` | 車站資訊牌外框（列車車站，遊戲用 `_mid`、`_far`） | `styles/modern/realistic/fittings/info_board_frame.glb` |
| `policeStation` | 派出所 | `styles/taiwan/lowpoly/civic/police_station.glb` |
| `fireStation` | 消防隊 | `styles/taiwan/lowpoly/civic/fire_station.glb` |
| `doorMap` | 寬木門 | `styles/taiwan/lowpoly/doors/door_wood_wide.glb` |
| `shoppingBag` | 塑膠提袋 | `styles/taiwan/lowpoly/handheld/shopping_bag.glb` |
| `shopSign01` | 招牌：麵店 | `styles/taiwan/lowpoly/signs/shop_sign_01.glb` |
| `shopSign02` | 招牌：藥局 | `styles/taiwan/lowpoly/signs/shop_sign_02.glb` |
| `shopSign03` | 招牌：五金行 | `styles/taiwan/lowpoly/signs/shop_sign_03.glb` |
| `shopSign04` | 招牌：髮廊 | `styles/taiwan/lowpoly/signs/shop_sign_04.glb` |
| `shopSign05` | 招牌：自助餐 | `styles/taiwan/lowpoly/signs/shop_sign_05.glb` |
| `shopSign06` | 招牌：機車行 | `styles/taiwan/lowpoly/signs/shop_sign_06.glb` |
| `shopSign07` | 招牌：銀樓 | `styles/taiwan/lowpoly/signs/shop_sign_07.glb` |
| `shopSign08` | 招牌：眼鏡行 | `styles/taiwan/lowpoly/signs/shop_sign_08.glb` |
| `shopSign09` | 招牌：早餐店 | `styles/taiwan/lowpoly/signs/shop_sign_09.glb` |
| `shopSign10` | 招牌：水果行 | `styles/taiwan/lowpoly/signs/shop_sign_10.glb` |
| `shopSign11` | 招牌：文具行 | `styles/taiwan/lowpoly/signs/shop_sign_11.glb` |
| `shopSign12` | 招牌：牛肉麵店 | `styles/taiwan/lowpoly/signs/shop_sign_12.glb` |
| `shopSign13` | 招牌：洗衣店 | `styles/taiwan/lowpoly/signs/shop_sign_13.glb` |
| `shopSign14` | 招牌：彩券行 | `styles/taiwan/lowpoly/signs/shop_sign_14.glb` |
| `shopSign15` | 招牌：飲料店 | `styles/taiwan/lowpoly/signs/shop_sign_15.glb` |
| `shopSign16` | 招牌：牙醫 | `styles/taiwan/lowpoly/signs/shop_sign_16.glb` |
| `streetLamp` | 路燈 | `styles/taiwan/lowpoly/street/street_lamp.glb` |
| `transformerBox` | 變電箱 | `styles/taiwan/lowpoly/street/transformer_box.glb` |
| `mailboxPair` | 郵筒（一對） | `styles/taiwan/lowpoly/street/mailbox_pair.glb` |
| `trafficCone` | 交通錐 | `styles/taiwan/lowpoly/street/traffic_cone.glb` |

## 透天厝零件（37）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `arcade` | 騎樓 | `styles/taiwan/lowpoly/house_parts/ground_floor/arcade.glb` |
| `room` | 一樓空屋 | `styles/taiwan/lowpoly/house_parts/ground_floor/room.glb` |
| `shutter` | 鐵捲門 | `styles/taiwan/lowpoly/house_parts/ground_floor/shutter.glb` |
| `shutter_half` | 鐵捲門（半開） | `styles/taiwan/lowpoly/house_parts/ground_floor/shutter_half.glb` |
| `shutter_dented` | 鐵捲門（撞凹） | `styles/taiwan/lowpoly/house_parts/ground_floor/shutter_dented.glb` |
| `shell` | 樓層側牆和後牆 | `styles/taiwan/lowpoly/house_parts/walls/shell.glb` |
| `front_wide` | 外牆：一扇大窗 | `styles/taiwan/lowpoly/house_parts/walls/front_wide.glb` |
| `front_two` | 外牆：兩扇窗 | `styles/taiwan/lowpoly/house_parts/walls/front_two.glb` |
| `front_balcony` | 外牆：陽台 | `styles/taiwan/lowpoly/house_parts/walls/front_balcony.glb` |
| `window_wide` | 鋁窗（四片） | `styles/taiwan/lowpoly/house_parts/windows/window_wide.glb` |
| `window_half` | 鋁窗（兩片） | `styles/taiwan/lowpoly/house_parts/windows/window_half.glb` |
| `window_bath` | 浴室氣窗 | `styles/taiwan/lowpoly/house_parts/windows/window_bath.glb` |
| `door_balcony` | 陽台落地門 | `styles/taiwan/lowpoly/house_parts/windows/door_balcony.glb` |
| `grille_wide` | 鐵窗（大） | `styles/taiwan/lowpoly/house_parts/windows/grille_wide.glb` |
| `grille_half` | 鐵窗（小） | `styles/taiwan/lowpoly/house_parts/windows/grille_half.glb` |
| `ac_split` | 分離式冷氣室外機 | `styles/taiwan/lowpoly/house_parts/utilities/ac_split.glb` |
| `ac_window` | 窗型冷氣 | `styles/taiwan/lowpoly/house_parts/utilities/ac_window.glb` |
| `roof_flat` | 頂樓和女兒牆 | `styles/taiwan/lowpoly/house_parts/roofs/roof_flat.glb` |
| `stair_house` | 樓梯間 | `styles/taiwan/lowpoly/house_parts/roofs/stair_house.glb` |
| `roof_tin` | 鐵皮屋頂 | `styles/taiwan/lowpoly/house_parts/roofs/roof_tin.glb` |
| `tin_room` | 頂樓加蓋鐵皮屋 | `styles/taiwan/lowpoly/house_parts/roofs/tin_room.glb` |
| `water_tank` | 水塔（直立） | `styles/taiwan/lowpoly/house_parts/utilities/water_tank.glb` |
| `water_tank_flat` | 水塔（橫躺） | `styles/taiwan/lowpoly/house_parts/utilities/water_tank_flat.glb` |
| `skirting` | 踢腳板 | `styles/taiwan/lowpoly/house_parts/interior/skirting.glb` |
| `door_frame` | 室內門框 | `styles/taiwan/lowpoly/house_parts/interior/door_frame.glb` |
| `shutter_curtain` | 鐵捲門的門片（往上推就開） | `styles/taiwan/lowpoly/house_parts/ground_floor/shutter_curtain.glb` |
| `shutter_frame` | 鐵捲門的捲箱和軌道 | `styles/taiwan/lowpoly/house_parts/ground_floor/shutter_frame.glb` |
| `room_open` | 一樓空屋（沒有東西，天花板留樓梯口） | `styles/taiwan/lowpoly/house_parts/ground_floor/room_open.glb` |
| `stairs` | 室內樓梯（磨石子，一層） | `styles/taiwan/lowpoly/house_parts/interior/stairs.glb` |
| `stair_rail` | 樓梯扶手（鐵欄杆、木扶手） | `styles/taiwan/lowpoly/house_parts/interior/stair_rail.glb` |
| `floor_rail` | 樓梯口欄杆（1 公尺） | `styles/taiwan/lowpoly/house_parts/interior/floor_rail.glb` |
| `rail_post` | 欄杆柱 | `styles/taiwan/lowpoly/house_parts/interior/rail_post.glb` |
| `balcony` | 陽台（單獨掛，方塊房子用） | `styles/taiwan/lowpoly/house_parts/walls/balcony.glb` |
| `window_trim_wide` | 窗框凸邊（大窗） | `styles/taiwan/lowpoly/house_parts/windows/window_trim_wide.glb` |
| `window_trim_half` | 窗框凸邊（小窗） | `styles/taiwan/lowpoly/house_parts/windows/window_trim_half.glb` |
| `drain_pipe` | 外牆水管（一層樓） | `styles/taiwan/lowpoly/house_parts/utilities/drain_pipe.glb` |

## 人、動作、手（23）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `male` | 路人・男 | `styles/taiwan/realistic/characters/people/male.bin` |
| `female` | 路人・女 | `styles/taiwan/realistic/characters/people/female.bin` |
| `survivor_man` | 主角・年輕男子（工作外套、牛仔褲、背包） | `styles/taiwan/realistic/characters/people/survivor_man.glb` |
| `survivor_young_man` | 寫實主角・青年男（#322，選角選到青年男時） | `styles/taiwan/realistic/characters/people/survivor_young_man.glb` |
| `survivor_young_woman` | 寫實主角・青年女（#322） | `styles/taiwan/realistic/characters/people/survivor_young_woman.glb` |
| `survivor_middle_man` | 寫實主角・中年男（#322） | `styles/taiwan/realistic/characters/people/survivor_middle_man.glb` |
| `survivor_middle_woman` | 寫實主角・中年女（#322） | `styles/taiwan/realistic/characters/people/survivor_middle_woman.glb` |
| `survivor_old_man` | 寫實主角・老年男（#322） | `styles/taiwan/realistic/characters/people/survivor_old_man.glb` |
| `survivor_old_woman` | 寫實主角・老年女（#322） | `styles/taiwan/realistic/characters/people/survivor_old_woman.glb` |
| `student_man` | 路人・年輕男（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/student_man_v3.glb` |
| `office_woman` | 路人・上班族女（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/office_woman_v3.glb` |
| `uncle` | 路人・中年阿伯（敞開的格子衫、汗衫、腰包；#1008 起用 `uncle_v4`，死後另有法線和遮罩兩張濕血圖） | `styles/taiwan/realistic/characters/people/uncle_v4.glb` |
| `uncle_v1` | 路人・中年阿伯以前的樣子（#322，對照用，網址加 `?uncle=v4` 輪流出現；沒接） | `styles/taiwan/realistic/characters/people/uncle.glb` |
| `uncle_v2` | 路人・中年阿伯的新衣服（#984，預覽用，網址加 `?uncle=v2` 才看得到；還沒接） | `styles/taiwan/realistic/characters/people/uncle_v2.glb` |
| `office_woman_v2` | 路人・上班族女新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/office_woman_v2.glb` |
| `worker_v2` | 路人・工人新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/worker_v2.glb` |
| `auntie_v2` | 路人・阿姨新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/auntie_v2.glb` |
| `student_man_v2` | 路人・年輕男新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/student_man_v2.glb` |
| `grandpa_v2` | 路人・阿公新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/grandpa_v2.glb` |
| `shopkeeper_v2` | 路人・老闆娘新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/shopkeeper_v2.glb` |
| `grandma_v2` | 路人・阿嬤新衣服的高解析版（#984；沒有接，線上用的是它的瘦身版） | `styles/taiwan/realistic/characters/people/grandma_v2.glb` |
| `uncle_v3` | 路人・中年阿伯的新臉、頭髮和鬍子（衣服同 `uncle_v2`；#996，預覽用，網址加 `?uncle=v3` 才看得到；還沒接） | `styles/taiwan/realistic/characters/people/uncle_v3.glb` |
| `auntie` | 路人・阿姨（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/auntie_v3.glb` |
| `grandpa` | 路人・阿公（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/grandpa_v3.glb` |
| `grandma` | 路人・阿嬤（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/grandma_v3.glb` |
| `worker` | 路人・工人（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/worker_v3.glb` |
| `shopkeeper` | 路人・老闆娘（敞開的外衣、內搭；#1013） | `styles/taiwan/realistic/characters/people/shopkeeper_v3.glb` |
| `raincoat_rider` | 主角套裝：雨衣、雨鞋、安全帽、口罩（#429，穿在任何身體外面） | `styles/taiwan/realistic/characters/outfits/raincoat_rider.glb` |
| `monk_robe` | 出家人和誦經的人的長袍，可加袈裟、可換色（#1194，meshmoor#555） | `styles/taiwan/realistic/characters/outfits/monk_robe.glb` |
| `people_clips` | 人物動作 | `styles/modern/realistic/characters/people_clips.glb` |
| `people_moves` | 人物日常動作 | `styles/modern/realistic/characters/people_moves.glb` |
| `hands_human` | 第一人稱的手（活人，右手） | `styles/modern/realistic/characters/hands_human.glb` |
| `hands_zombie` | 第一人稱的手（當殭屍，張開） | `styles/modern/realistic/characters/hands_zombie.glb` |
| `hands_human_grip` | 第一人稱的手（握拳拿東西） | `styles/modern/realistic/characters/hands_human_grip.glb` |
| `hands_human_trigger` | 第一人稱的手（食指扣扳機） | `styles/modern/realistic/characters/hands_human_trigger.glb` |
| `hands_human_support` | 第一人稱的手（托著槍管前段） | `styles/modern/realistic/characters/hands_human_support.glb` |
| `hands_glove_work` | 第一人稱的手套（工地粗工手套） | `styles/modern/realistic/characters/hands_glove_work.glb` |
| `hands_glove_work_grip` | 第一人稱的手套（握拳） | `styles/modern/realistic/characters/hands_glove_work_grip.glb` |
| `hands_glove_work_trigger` | 第一人稱的手套（扣扳機） | `styles/modern/realistic/characters/hands_glove_work_trigger.glb` |
| `hands_glove_work_support` | 第一人稱的手套（托槍管） | `styles/modern/realistic/characters/hands_glove_work_support.glb` |

路燈的燈頭位置也寫在模型裡（`extras.sockets.head`）。

## 武器（14）

握點、槍口、拋殼口、準星、彈匣跟著模型走（#525）：寫在 GLB 第一個節點的 `extras.sockets`（meshmoor `tools/sockets.py`，產生器重做模型後要再跑一次），格式同 `sockets`。`config.json` 那一行寫成物件帶 `sockets` 時以它為準。粗糙度用模型自己的材質。

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `cleaver` | 菜刀 | `styles/modern/lowpoly/weapons/cleaver.glb` |
| `billhook` | 柴刀 | `styles/taiwan/realistic/weapons/billhook.glb` |
| `stick` | 棍子 | `styles/modern/lowpoly/weapons/stick.glb` |
| `bat` | 球棒 | `styles/modern/lowpoly/sports_gear/bat.glb` |
| `service_pistol` | 制式手槍 | `styles/modern/realistic/weapons/service_pistol.glb` |
| `service_rifle` | 制式步槍 | `styles/modern/realistic/weapons/service_rifle.glb` |
| `worn_pistol` | 舊手槍 | `styles/modern/realistic/weapons/worn_pistol.glb` |
| `worn_carbine` | 舊卡賓槍 | `styles/modern/realistic/weapons/worn_carbine.glb` |
| `compact_smg` | 衝鋒槍（#581） | `styles/modern/realistic/weapons/compact_smg.glb` |
| `belt_mg` | MG3 機槍（#842） | `styles/modern/realistic/weapons/belt_mg.glb` |
| `pistol_casing` | 開槍跳出來的彈殼（#581） | `styles/modern/realistic/weapons/pistol_casing.glb` |
| `zombie_tongue` | 當殭屍吐的長舌（#788） | `styles/modern/realistic/weapons/zombie_tongue.glb` |
| `zombie_tongue_tip` | 舌尖（#788） | `styles/modern/realistic/weapons/zombie_tongue_tip.glb` |
| `wood_chip` | 門被撞開時飛的木屑（#858，用遠景版 `driftwood_far` 縮小） | `styles/modern/realistic/nature/driftwood.glb` |

## 家具（附備份的）（24）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `bar_counter` | 吧台 | `styles/modern/realistic/furniture/dining/bar_counter.glb` |
| `bar_shelf` | 酒櫃 | `styles/modern/realistic/furniture/dining/bar_shelf.glb` |
| `bookcase` | 書櫃 | `styles/modern/realistic/furniture/cabin/bookcase.glb` |
| `buffet_table` | 自助餐台 | `styles/modern/realistic/furniture/dining/buffet_table.glb` |
| `cargo_crates` | 貨箱堆 | `styles/modern/realistic/furniture/service/cargo_crates.glb` |
| `costume_rack` | 戲服架 | `styles/modern/realistic/furniture/leisure/costume_rack.glb` |
| `display_case` | 玻璃展示櫃 | `styles/modern/realistic/furniture/leisure/display_case.glb` |
| `double_bed` | 雙人床 | `styles/modern/realistic/furniture/cabin/double_bed.glb` |
| `folding_screen` | 黃銅屏風 | `styles/modern/realistic/furniture/leisure/folding_screen.glb` |
| `kitchen_counter` | 料理台 | `styles/modern/realistic/furniture/dining/kitchen_counter.glb` |
| `kitchen_cupboard` | 高櫥櫃 | `styles/modern/realistic/furniture/dining/kitchen_cupboard.glb` |
| `luggage_pile` | 行李堆 | `styles/modern/realistic/furniture/service/luggage_pile.glb` |
| `prop_trunk` | 道具箱 | `styles/modern/realistic/furniture/leisure/prop_trunk.glb` |
| `roll_cage` | 不鏽鋼籠車 | `styles/modern/realistic/furniture/service/roll_cage.glb` |
| `round_table` | 圓餐桌 | `styles/modern/realistic/furniture/dining/round_table.glb` |
| `staff_locker` | 員工置物櫃 | `styles/modern/realistic/furniture/service/staff_locker.glb` |
| `theatre_seat` | 劇院座椅 | `styles/modern/realistic/furniture/leisure/theatre_seat.glb` |
| `wardrobe` | 衣櫃 | `styles/modern/realistic/furniture/cabin/wardrobe.glb` |
| `wardrobe_clothes` | 衣櫃裡的衣服 | `styles/modern/realistic/furniture/cabin/wardrobe_clothes.glb` |
| `sofa` | 三人沙發 | `styles/modern/realistic/furniture/home/sofa.glb` |
| `coffee_table` | 茶几 | `styles/modern/realistic/furniture/home/coffee_table.glb` |
| `tv_cabinet` | 電視櫃加電視 | `styles/modern/realistic/furniture/home/tv_cabinet.glb` |
| `fridge` | 冰箱 | `styles/modern/realistic/furniture/home/fridge.glb` |
| `altar_table` | 神明廳神桌 | `styles/taiwan/realistic/furniture/altar_table.glb` |
| `bed_skirt` | 床裙（遮住床底，翻找時掀起來） | `styles/modern/realistic/furniture/cabin/bed_skirt_mid.glb` |

## 植物（另有中、遠兩級）（25）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `bamboo_clump` | 竹叢 | `styles/modern/realistic/nature/forest/bamboo_clump.glb` |
| `sapling_a` | 小樹 | `styles/modern/realistic/nature/forest/sapling_a.glb` |
| `sapling_b` | 小樹（細葉、歪） | `styles/modern/realistic/nature/forest/sapling_b.glb` |
| `giant_taro` | 姑婆芋 | `styles/modern/realistic/nature/forest/giant_taro.glb` |
| `silvergrass` | 芒草 | `styles/modern/realistic/nature/silvergrass.glb` |
| `grass_tuft` | 草葉（一叢，鋪草地和牆腳雜草，沒有中、遠級） | `styles/taiwan/lowpoly/nature/grass_tuft.glb` |
| `tree_slim_a` | 高瘦闊葉樹（細葉） | `styles/modern/realistic/nature/forest/tree_slim_a.glb` |
| `tree_slim_b` | 高瘦闊葉樹（斜） | `styles/modern/realistic/nature/forest/tree_slim_b.glb` |
| `tree_round_a` | 圓冠闊葉樹 | `styles/modern/realistic/nature/forest/tree_round_a.glb` |
| `cryptomeria_a` | 柳杉 | `styles/modern/realistic/nature/forest/cryptomeria_a.glb` |
| `cryptomeria_b` | 柳杉（瘦、下枝少） | `styles/modern/realistic/nature/forest/cryptomeria_b.glb` |
| `tree_round_b` | 圓冠闊葉樹（矮寬） | `styles/modern/realistic/nature/forest/tree_round_b.glb` |
| `taiwan_red_pine_a` | 台灣二葉松 | `styles/modern/realistic/nature/forest_trees/taiwan_red_pine_a.glb` |
| `taiwan_red_pine_b` | 台灣二葉松（矮、傘形） | `styles/modern/realistic/nature/forest_trees/taiwan_red_pine_b.glb` |
| `taiwan_cypress_a` | 檜木 | `styles/modern/realistic/nature/forest_trees/taiwan_cypress_a.glb` |
| `taiwan_cypress_b` | 檜木（老樹） | `styles/modern/realistic/nature/forest_trees/taiwan_cypress_b.glb` |
| `taiwan_hemlock_a` | 鐵杉 | `styles/modern/realistic/nature/forest_trees/taiwan_hemlock_a.glb` |
| `taiwan_hemlock_b` | 鐵杉（矮） | `styles/modern/realistic/nature/forest_trees/taiwan_hemlock_b.glb` |
| `taiwan_fir_a` | 冷杉 | `styles/modern/realistic/nature/forest_trees/taiwan_fir_a.glb` |
| `taiwan_fir_b` | 冷杉（矮） | `styles/modern/realistic/nature/forest_trees/taiwan_fir_b.glb` |
| `taiwan_fir_dead` | 冷杉枯立木 | `styles/modern/realistic/nature/forest_trees/taiwan_fir_dead.glb` |
| `casuarina_a` | 木麻黃 | `styles/modern/realistic/nature/forest_trees/casuarina_a.glb` |
| `casuarina_b` | 木麻黃（被海風吹斜） | `styles/modern/realistic/nature/forest_trees/casuarina_b.glb` |
| `mangrove_a` | 水筆仔（紅樹林） | `styles/modern/realistic/nature/forest_trees/mangrove_a.glb` |
| `mangrove_b` | 水筆仔（矮） | `styles/modern/realistic/nature/forest_trees/mangrove_b.glb` |
| `street_tree` | 行道樹（6.9 公尺，最低葉離地 2.55 公尺） | `styles/modern/realistic/nature/forest/street_tree.glb` |
| `farm_betel_palm` | 檳榔樹 | `styles/modern/realistic/nature/farm/betel_palm.glb` |
| `farm_rice_patch` | 水稻（一叢 2 公尺見方） | `styles/modern/realistic/nature/farm/rice_patch.glb` |
| `farm_acacia` | 相思樹 | `styles/modern/realistic/nature/farm/acacia.glb` |
| `farm_banana` | 香蕉叢 | `styles/modern/realistic/nature/farm/banana.glb` |
| `garden_shrub_round` | 矮樹叢（修剪過，一整叢 7.6 公尺） | `styles/modern/realistic/nature/garden/shrub_round.glb` |
| `garden_cherry_tree` | 櫻花（滿開） | `styles/modern/realistic/nature/garden/cherry_tree.glb` |
| `garden_pine` | 庭院松樹 | `styles/modern/realistic/nature/garden/pine.glb` |
| `garden_court_tree` | 柏樹（尖塔形） | `styles/modern/realistic/nature/garden/court_tree.glb` |
| `garden_tree_round` | 圓樹（矮，遮蔭用） | `styles/modern/realistic/nature/garden/tree_round.glb` |
| `garden_tree_round_tall` | 圓冠行道樹（修過下枝，5.5 公尺，最低葉離地 2.4 公尺） | `styles/modern/realistic/nature/garden/tree_round_tall.glb` |
| `garden_shell_ginger` | 月桃 | `styles/modern/realistic/nature/garden/shell_ginger.glb` |
| `garden_hibiscus` | 朱槿 | `styles/modern/realistic/nature/garden/hibiscus.glb` |
| `bank_grass_a` | 邊坡長草 | `styles/modern/realistic/nature/bank/bank_grass_a.glb` |
| `bank_grass_b` | 貼地長草 | `styles/modern/realistic/nature/bank/bank_grass_b.glb` |
| `bank_grass_c` | 抽穗長草 | `styles/modern/realistic/nature/bank/bank_grass_c.glb` |
| `bank_sweep` | 一片長草（遠看） | `styles/modern/realistic/nature/bank/bank_sweep.glb` |
| `bank_boulder` | 半埋大石 | `styles/modern/realistic/nature/bank/bank_boulder.glb` |
| `bank_slab` | 半埋石板 | `styles/modern/realistic/nature/bank/bank_slab.glb` |
| `bank_shard` | 碎石 | `styles/modern/realistic/nature/bank/bank_shard.glb` |
| `bank_face_a` | 貼坡岩壁 | `styles/modern/realistic/nature/bank/bank_face_a.glb` |
| `bank_face_b` | 貼坡岩壁（鏡像） | `styles/modern/realistic/nature/bank/bank_face_b.glb` |
| `shrub_wild` | 野生灌木 | `styles/modern/realistic/nature/forest/shrub_wild.glb` |
| `weed_flower` | 野花雜草 | `styles/modern/realistic/nature/forest/weed_flower.glb` |
| `fern_clump` | 蕨叢 | `styles/modern/realistic/nature/forest/fern_clump.glb` |
| `pot_clay` | 陶盆闊葉 | `styles/modern/realistic/nature/pots/pot_clay.glb` |
| `pot_plastic` | 塑膠盆蕨 | `styles/modern/realistic/nature/pots/pot_plastic.glb` |
| `foam_box` | 保麗龍箱盆栽 | `styles/modern/realistic/nature/pots/foam_box.glb` |

## 汽車（中、遠兩級跟著換）（31）

車身、輪子各一個代號。長寬和輪子位置還寫在 `src/lib/game/cars.ts`（#525），換尺寸不同的車要等那張。

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `ambulance` | 救護車車身 | `styles/modern/realistic/vehicles/cars/ambulance.glb` |
| `bus_city` | 市區公車車身 | `styles/modern/realistic/vehicles/cars/bus_city.glb` |
| `car_wheel_alloy` | 小客車輪子（鋁圈） | `styles/modern/realistic/vehicles/cars/car_wheel_alloy.glb` |
| `car_wheel_cap` | 小客車輪子（鐵圈加蓋） | `styles/modern/realistic/vehicles/cars/car_wheel_cap.glb` |
| `citycar_body` | 小型都會車車身 | `styles/modern/realistic/vehicles/cars/citycar_body.glb` |
| `coach` | 遊覽車車身 | `styles/modern/realistic/vehicles/cars/coach.glb` |
| `coupe_body` | 雙門跑車車身 | `styles/modern/realistic/vehicles/cars/coupe_body.glb` |
| `fire_engine` | 消防車車身 | `styles/modern/realistic/vehicles/cars/fire_engine.glb` |
| `hatchback_body` | 五門掀背車車身 | `styles/modern/realistic/vehicles/cars/hatchback_body.glb` |
| `mpv` | 七人座車身 | `styles/modern/realistic/vehicles/cars/mpv.glb` |
| `offroad_wheel` | 越野車輪子 | `styles/modern/realistic/vehicles/offroad_wheel.glb` |
| `pickup_body` | 雙排座皮卡車身 | `styles/modern/realistic/vehicles/pickup_body.glb` |
| `police_car` | 警車車身 | `styles/modern/realistic/vehicles/cars/police_car.glb` |
| `sedan_90s_body` | 九〇年代老轎車車身 | `styles/modern/realistic/vehicles/cars/sedan_90s_body.glb` |
| `sedan_body` | 四門轎車車身 | `styles/modern/realistic/vehicles/cars/sedan_body.glb` |
| `service_wheel_dual` | 大車輪子（後，雙胎） | `styles/modern/realistic/vehicles/cars/service_wheel_dual.glb` |
| `service_wheel_large` | 大車輪子（前，單胎） | `styles/modern/realistic/vehicles/cars/service_wheel_large.glb` |
| `service_wheel_small` | 公務車輪子 | `styles/modern/realistic/vehicles/cars/service_wheel_small.glb` |
| `suv_family` | 中型休旅車身 | `styles/modern/realistic/vehicles/cars/suv_family.glb` |
| `suv_small` | 小型休旅車身 | `styles/modern/realistic/vehicles/cars/suv_small.glb` |
| `suv_wheel` | 休旅車輪子 | `styles/modern/realistic/vehicles/cars/suv_wheel.glb` |
| `taxi_estate` | 計程車車身（旅行車） | `styles/modern/realistic/vehicles/cars/taxi_estate.glb` |
| `truck_box` | 3.5 噸箱型貨車 | `styles/modern/realistic/vehicles/cars/truck_box.glb` |
| `truck_canvas` | 帆布篷小貨車 | `styles/modern/realistic/vehicles/cars/truck_canvas.glb` |
| `truck_flatbed` | 平斗小貨車 | `styles/modern/realistic/vehicles/cars/truck_flatbed.glb` |
| `truck_garbage` | 垃圾車 | `styles/modern/realistic/vehicles/cars/truck_garbage.glb` |
| `truck_mixer` | 水泥預拌車 | `styles/modern/realistic/vehicles/cars/truck_mixer.glb` |
| `truck_wheel` | 貨車輪子 | `styles/modern/realistic/vehicles/cars/truck_wheel.glb` |
| `truck_wheel_small` | 小貨車輪子 | `styles/modern/realistic/vehicles/cars/truck_wheel_small.glb` |
| `van_box` | 方頭廂型車車身 | `styles/modern/realistic/vehicles/cars/van_box.glb` |
| `van_wheel` | 廂型車輪子 | `styles/modern/realistic/vehicles/cars/van_wheel.glb` |

## 燈（1）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `tube_lamp` | 日光燈管 | `styles/modern/realistic/lighting/tube_lamp.glb` |

## 室內擺設（程式有點名、沒附備份）（6）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `ceiling_lamp` | 圓形吸頂燈 | `styles/modern/realistic/lighting/ceiling_lamp.glb` |
| `elevator_door` | 電梯門（大樓門廳，縮成 0.66 倍） | `styles/modern/realistic/fittings/elevator_door.glb` |
| `shower_stall` | 淋浴間 | `styles/modern/realistic/furniture/cabin/shower_stall.glb` |
| `grand_piano` | 平台鋼琴 | `styles/modern/realistic/furniture/leisure/grand_piano.glb` |
| `laundry_cart` | 洗衣推車 | `styles/modern/realistic/furniture/service/laundry_cart.glb` |
| `towel_cart` | 毛巾車 | `styles/modern/realistic/furniture/service/towel_cart.glb` |

## 做好了、還沒接進遊戲的末日街景（#312、#307）（18）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `scooter_fallen` | 倒地機車 | `styles/modern/realistic/vehicles/wrecks/scooter_fallen.glb` |
| `scooter_burnt` | 燒毀機車 | `styles/modern/realistic/vehicles/wrecks/scooter_burnt.glb` |
| `sedan_wrecked` | 撞毀轎車 | `styles/modern/realistic/vehicles/wrecks/sedan_wrecked.glb` |
| `bollard` | 港邊繫船柱 | `styles/modern/realistic/street/bollard.glb` |
| `tyreFender` | 輪胎護舷 | `styles/modern/realistic/street/tyre_fender.glb` |
| `litter_bricks` | 碎磚碎石 | `styles/modern/realistic/street/litter_bricks.glb` |
| `litter_glass` | 碎玻璃 | `styles/modern/realistic/street/litter_glass.glb` |
| `litter_paper` | 紙屑紙板 | `styles/modern/realistic/street/litter_paper.glb` |
| `dumpster` | 子母車 | `styles/modern/realistic/street/dumpster.glb` |
| `trash_bags` | 黑垃圾袋堆 | `styles/modern/realistic/street/trash_bags.glb` |
| `sign_fallen` | 倒下的路牌 | `styles/modern/realistic/street/sign_fallen.glb` |
| `pole_fallen` | 倒下的電線桿 | `styles/modern/realistic/street/pole_fallen.glb` |
| `footbridge` | 天橋 | `styles/modern/realistic/street/footbridge.glb` |
| `fire_escape` | 鐵製防火梯 | `styles/modern/realistic/street/fire_escape.glb` |
| `vending_machine` | 飲料販賣機 | `styles/modern/realistic/street/vending_machine.glb` |
| `barricade` | 路障 | `styles/modern/realistic/street/barricade.glb` |
| `supply_stack` | 物資箱堆 | `styles/modern/realistic/street/supply_stack.glb` |
| `sealed_shopfront` | 封死店面 | `styles/modern/realistic/street/sealed_shopfront.glb` |
| `military_backpack` | 軍用後背包 | `styles/modern/realistic/props/military_backpack.glb` |
| `arm_bandage` | 手臂包紮帶 | `styles/modern/realistic/props/arm_bandage.glb` |

## 做好了、還沒接進遊戲的河岸、側牆（#348）（8）

| 代號 | 是什麼 | 接哪個檔 |
|---|---|---|
| `shell_plain` | 樓層側牆和後牆（側牆乾淨，髒污給遊戲畫） | `styles/taiwan/lowpoly/house_parts/walls/shell_plain.glb` |
| `bank_grass_a` | 邊坡長草 | `styles/modern/realistic/nature/bank/bank_grass_a.glb` |
| `bank_grass_b` | 貼地長草 | `styles/modern/realistic/nature/bank/bank_grass_b.glb` |
| `bank_grass_c` | 抽穗長草 | `styles/modern/realistic/nature/bank/bank_grass_c.glb` |
| `bank_sweep` | 一片長草（遠看用） | `styles/modern/realistic/nature/bank/bank_sweep.glb` |
| `bank_boulder` | 半埋大石 | `styles/modern/realistic/nature/bank/bank_boulder.glb` |
| `bank_slab` | 半埋石板 | `styles/modern/realistic/nature/bank/bank_slab.glb` |
| `bank_shard` | 碎石 | `styles/modern/realistic/nature/bank/bank_shard.glb` |
| `bank_face_a` | 貼坡岩壁 | `styles/modern/realistic/nature/bank/bank_face_a.glb` |
| `bank_face_b` | 貼坡岩壁（鏡像） | `styles/modern/realistic/nature/bank/bank_face_b.glb` |

## 貼圖、介面圖、字型（#467）

代號、檔案、中文名、分類在 `src/resources/config.json` 的 `assets`；遊戲自己的預設檔在 `src/resources/assetSlots.json`。

- **換圖**：改 `config.json` 那一行的 `file`（新檔先放進 meshmoor），合進 `main` 就上線，不用改程式。共用同一個檔的地方會一起換。地面、道路、屋頂、外牆的圖疊成一組用，新圖的長寬要跟舊的一樣。
- **新增**：`config.json` 和 `assetSlots.json` 各加一行，`library.test.ts` 沒加會紅。
- `at` 是 `art`（保留圖：在 R2 `tiecuo-art` 上傳同名檔）、`site`（隨網站出貨）、`web`（外部）的，改 `file` 只影響圖鑑，遊戲不讀。

