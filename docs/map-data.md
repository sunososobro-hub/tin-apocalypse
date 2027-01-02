# 地圖資料

路、房子、樹的位置是自己切的，放在自己的 R2；沒切到的地方、或 R2 連不上，就是空白，不問別人的伺服器（#80）。

| 要做什麼 | 怎麼做 |
|---|---|
| 更新資料、換範圍、改切圖規則 | 到 mapmoor 做：[`docs/map-tools.md`](https://github.com/sunososobro-hub/mapmoor/blob/main/docs/map-tools.md)。切到測試位置、看過圖，owner 核准後上線（sunososobro-hub/mapmoor#8） |
| 退回舊的一版 | 同一份文件的「換指標」：mapmoor 的 Actions → `map`，`point` 選 `back`，owner 核准。舊檔都還在 R2，各版的指標也列在那裡 |
| 看新舊對照圖 | Actions 的 `map-shots` 跑完，圖在 `map-shots` 分支；還沒上線的用 `REAL=1 MAP_POINTER=v/map-test.json node tools/preview.mjs …` 看 |

## 怎麼運作

1. 切圖、抽查、上傳、換 `v/map.json`：都在 mapmoor，資料從哪來、每一層收什麼見 [`docs/map-tools.md`](https://github.com/sunososobro-hub/mapmoor/blob/main/docs/map-tools.md)
2. 網站：`src/lib/tile-processing/vector/providers/fetchVectorTile.ts`，每一格只問自己的 R2，沒有就是空白

- R2 桶是 `tiecuo-tiles`。網站直接讀桶的網域 `map.jovenven.com`（不算 Worker 次數；CORS 設在桶上）。寫入走 Worker `tiecuo-map`，程式和規則在 mapmoor（`tools/map/worker.js`）。這個倉庫只能存檔（`map-island` 用），不能換 `v/map.json`
- **`dem-data` 分支不可刪**：全台高度檔的來源分兩段放在那裡，mapmoor 的 `dem` 流程從那裡接起來
- `map.jovenven.com` 沒有設快取規則，Cloudflare 不會快取圖磚檔，每次下載都算一次 R2 讀取（一個月 1,000 萬次免費，超過收錢）。所以抓過的留在瀏覽器裡（`KeptSource.ts`，最多約 3,000 片，#893），要讀這些檔一律用它，不要直接用 pmtiles 的 `FetchSource`
- 高低起伏來自內政部 DTM 和 Terrain Tiles，不在這裡面
- 資料是 OpenStreetMap 的（ODbL），畫面上的 © OpenStreetMap 不能拿掉

## 靠海的堤（`seaBarrier` 層，#1081）

只在第 16 級，跟 `harbour` 層分開；舊版遊戲不認得這些 `type`，直接略過。

收哪些、有哪些欄位、怎麼算靠海，在 mapmoor 的 `docs/map-tools.md`「圖磚裡多收的層」。

- 遊戲端：`VectorFeatureCollection.seaBarriers`（沒有就沒這欄），每條是 `polyline` 或 `area`，`descriptor.type === 'seaBarrier'`、`barrierKind` 是 `breakwater`／`groyne`／`seawall`。刻意不放進 `polylines`、`areas`，畫地面、路、房子的程式看不到。

## 橋（`bridge` 層，#686）

哪些線算橋、有哪些欄位，在 mapmoor 的 `docs/map-tools.md`「圖磚裡多收的層」。這層只標出哪幾段是橋，路本身照舊在原來的層。

- 解析在 Mapmoor（`collection.bridges`）。挑哪些路上橋（`getRoadBridges`，在圖磚 Worker 裡）、橋面高度、走上去的高度也在 Mapmoor（那邊的 `docs/bridges.md`，mapmoor#67），要改規則改那邊再換版。遊戲端：`app/three/bridges.ts` 畫橋面、欄杆、橋墩。全台同一套規則；數值在 `config.json` 的 `bridges`。**預設開**，網址 `?bridges=0` 關掉。圖 `docs/shots/686-road-bridge.jpg`
  - **要不要抬只在圖磚端決定一次**：連在一起的橋總長不到 `minLength` 的當涵管，照舊鋪在地上；伸到圖磚外的一定抬（兩邊圖磚答案才會一樣）。抬了就從地上拿掉：車道、同一個 `osmId` 的人行道和自行車道、橋的外框（`man_made=bridge` 的鋪面）。人行道貼著車道橋走的（#1160 不抬的那些）跟著這座橋一起抬；圖上畫進車道裡的那種（這裡的路比實際寬）推到車道外緣，兩端回到原位
  - **橋頭**：接得到別條路的一端留 6 公尺貼地的路，引道蓋住它，路口才不會變成死路。兩座橋在地上的路口相接，兩邊都落地
  - 蓋房子、挪電線桿、路邊擺設仍照「有橋」的路網算，橋下不會長出房子；橋面底下又是水的長椅、雕像拿掉
  - **高度**：兩端貼地，中間沿兩端連線的高度（分岔處照各臂長度加權）再加 `layer` 1 的 `clearance`、每多一層加 `perLayer`，坡度 `slope`。圖磚邊界切開、隔壁還沒載到的端點不算橋頭；隔壁載到了卻沒有接續就落地
  - **橋面**跟地上的路同一個 shader（`MapMaterials.createDeck`），車道、邊線、黃線、磨損都一樣；人行道高 15 公分。欄杆是矮水泥加看得穿的鐵欄，會插進別條橋面的那段不蓋。引道離地不到 2 公尺的一段是實心的。橋墩避開底下的車道和橋面
  - **遠近**：橋面跟著圖磚全部畫，橋墩、橋底只畫鏡頭 1500 公尺內，欄杆（三角形最多）只畫 600 公尺內。重算分成小步放進 `context.work`，算好一次換上（大台北 169 格、158 公里橋面，拆成 400 多步）
  - **車流**：`TileRoad.isBridge` 帶到 `RoadLine.isBridge`，車和機車照橋面高度放；橋上和橋下互不擋路、互不藏車，搶得到的只有同一層的車。玩家開的車、路人和殭屍沿引道上橋（`WalkCollision.followDeck`）
  - **有自己模型的橋**（#1356 關渡大橋、#1434 淡江大橋）：讓位規則和怎麼加在 `docs/engine-three.md`「列車沿線地標」
  - 還沒做：鐵路橋沒有橋面（照舊鋪在地上和水上）、車走的吊橋沒有塔和纜繩、倒地飛出去的身體、雙人對戰的對手
- **步道橋**（#1160，預設開，`bridges.foot`；網址 `?footbridges=0` 關掉）：`footway`、`path`、`cycleway` 的橋也有橋面、欄杆，兩端接到地上。挑哪些是 Mapmoor 的 `getFootbridges`（在圖磚 Worker 裡），高度和車道橋同一個 `buildBridgeDecksInSteps`，畫法同一個 `three/bridges.ts`。跟車道橋的開關、數值分開。圖 `docs/shots/1160-footbridges.jpg`
  - 離兩端連線多高看下面是什麼：什麼都沒有（木棧道）`clearance`、跨 `waterway` 用 `overWater`、跨路或鐵路用 `overRoad`（坡道照全長的三分之一算，最陡 `steepest`）。寬度取圖上的 `width` 或橋的外框（`man_made=bridge` 的鋪面，不再鋪在水上），至少 `minWidth`
  - 有路在中途接上來的地方，橋面落到地上。欄杆只在會摔超過 0.6 公尺或下面是水的地方。3 公尺以下每 `postEvery` 一根柱子，更高的每 `pierEvery` 一根，高過水面的不立柱
  - 上了橋的步道不再鋪在地上和水上，所以橋下的水照樣是水（水圖的規則不用改）；人在橋上由 `WalkCollision` 的橋面高度判斷
  - 不收：`steps`、有一半以上貼著車道橋走的（離車道 3 公尺內，跟那座橋一起處理）、連起來不到 `minLength` 的。這些照舊鋪在地上
  - **吊橋**：`bridge:structure=suspension` 的步道橋有兩座橋塔、主纜、吊索和拉到岸上的斜纜；沒有這一欄的舊圖磚照舊畫。`simple-suspension`（沒有塔的繩橋）、`cable-stayed` 不算。圖 `docs/shots/1160-suspension.jpg`
    - 哪些是吊橋、把一座橋的各段接回一條線是 Mapmoor 的 `getHungDecks`；伸到還沒載到的圖磚裡的先不畫，免得塔跟著地圖跑。`app/three/suspension.ts` 擺塔和纜繩，併成一個網格、一次畫完，只做鏡頭 1500 公尺內的
    - 塔和鋼纜是 meshmoor 的 `suspension_tower`、`steel_cable`，纜繩怎麼垂、斜纜落在哪是 partmoor 的 `cables`。塔照橋寬和高度拉：塔腳和塔頂不變形，只拉中間
    - 數值在 `config.json` 的 `bridges.foot.hung`：`inset` 塔離橋頭多遠（佔全長）、`sag` 主纜垂多深（佔兩塔距離，至少 `leastSag` 公尺）、`low` 最低點離橋面、`fall` 斜纜一公尺降多少、`every` 吊索間隔、`main`／`hanger` 粗細（半徑）
    - 吊橋不立橋墩。塔柱擋人，橋面走得過去

## 國道（#1440）

國道和匝道的平順橋面、路肩、護欄線由 Mapmoor 算（`getMotorways`、`getMotorwayEdgesInSteps`，那邊的 `docs/motorways.md`），要改規則改那邊。遊戲端全台同一套，數值在 `config.json` 的 `highways`；網址 `?highways=0` 整組關掉，橋變回一般的橋。圖 `docs/shots/1440-highways.jpg`

- `three/bridges.ts` 接起圖磚、畫橋面和路肩（`highwayShoulders.ts`）、把護欄做成牆（人和車過不去，匝道口是開的），結果放在 `context.highways`。國道的橋不畫細鐵欄杆
- `three/highwayThings.ts` 畫護欄、門架、牌、高桿燈：meshmoor 的 `highway/`，同一種合批、三級遠近，國道附近才下載。擺在哪在 `lib/scenery/highwayStands.ts`：平面路段外側鋼板、中央和橋上混凝土；出口前 1 公里（路太寬就改懸臂）是跨路門架，2 公里和 500 公尺是懸臂，出口牌在分流的尖端，里程和速限在右護欄外。上面有橋、或找不到路邊的就不放
- 路肩和護欄邊不長草木（`highwayClearing.ts`）
- **牌子上的字**：近的牌才有，最多 24 塊。跟店面招牌一樣是字型的外框做成的形狀（`lib/scenery/highwayLetters.ts`，貼上去在 `three/highwayWords.ts`），不是貼圖，放大不糊。寫什麼在 `lib/scenery/highwaySigns.ts`；用到新字要跑 `python3 tools/highways/glyphs.py`
- **資料** `src/resources/highways.json`（壓縮後約 44 KB，附近有國道才抓）：9 條國道雙向的出口名稱、編號、通往哪裡、速限，都是 OSM 的。沒有名稱的出口不放牌，不編。里程是算的：出口編號就是它在第幾公里，用附近雙向的出口校正，誤差約半公里。更新：`node tools/highways/fetch.mjs <資料夾>`（OSM 官方 API，約 430 次小請求，慢慢抓）再 `node tools/highways/build.mjs <資料夾>`
- **高桿燈**在離匝道 `lampReach` 公尺內，每 `lampEvery` 公尺一支。跟街上的路燈同一個開關（停電，#584），所以現在不亮；`lampsBurn` 改 `true` 就只有國道亮，網址 `&highwaylamps=1` 先看

## 日本富士山一帶（#668）

到 mapmoor 切：`map` 流程，`area` 選 `japan`（範圍在那邊的 `tools/map/japan.json`），只存進 R2、不換 `v/map.json`（台灣不受影響）。切完把它印的 `stored:` 檔名填進 `Config.FujiMapFile`。網站的範圍寫在 `src/lib/tile-processing/vector/providers/fuji.ts`，改範圍兩邊一起改。高度用 Terrain Tiles。

## 雲蓮島（放鬆模式，#1031）

小琉球東邊約 7 公里一座虛構的島（主峰北緯 22.36、東經 120.44），只有放鬆模式看得到。網址 `?mode=relax` 直接進去；別的模式完全不讀這些檔。

- **檔案**：`tools/map/island/`。`heights.pmtiles` 是高度（第 13 級約 9.6 公尺一格，含海底；第 12、9 級給遠看的地面），`map.pmtiles` 是路、沙灘、礁岸、樹林、水（第 13～16 級）。`map-island` 流程核對後只存進 R2，不換 `v/map.json`、不動全台的高度檔。檔名填在 `Config.IslandMapFile`、`Config.IslandHeightFile`
- **改路、沙灘、樹林**：改 `shape.json` 或 `build.mjs` → `node tools/map/island/build.mjs` → `check.mjs` → 新檔名（`sha256sum` 前 40 碼）填進 Config。**改島形、高度**：`export.mjs`，來源檔不在這個庫
- **順序**：先把 `tools/map/` 合進 `main`（流程只在 `main` 能寫 R2），再合用到新檔名的程式
- **座標**：`src/lib/scenery/island.ts` 的 `toMap`、`toIsland`（島的本地公尺，x 東、z 南）；`tools/map/island/project.mjs` 有同一組數字，兩邊一起改
- **細高度怎麼套上去**：地面照舊 38 公尺一格，島上比這細的部分當成整地（`Earthworks` 的 `getDetail`），走路、車、畫面都走原本的路。海面的地是 0；海底深度用 `getIslandFloor`（浮潛用）；東岸礁岸外 150 公尺內是水深 2～6 公尺的平台
- **網頁開著時不能切換有沒有島**：第一塊圖磚之前就要決定（`showIsland`），所以換模式要重新載入
- **進出**：首頁「放鬆」就是換到 `?mode=relax` 這個網址（`goToIsland`），重新整理、分享連結都還在島上；從島上去玩別的，先把它從網址拿掉再重新載入（`reloadOffIsland`）。載入畫面和分頁標題寫「綠島」（`IslandName`），不寫遊戲名字
- **出生點和天空**（#1236）：進放鬆模式站在綠島石朗的海邊，不在雲蓮島；雲蓮島照舊在地圖上（`?mode=relax#緯度,經度,…`）。`config.json` 的 `scenery.start`（`pitch` 是第三人稱站定時鏡頭往下看幾度；進場是第一人稱、平視，#1403）和 `scenery.sky`（停住的時刻、雲量）；只在放鬆模式用
- **「實驗中」標籤**：`config.json` 的 `scenery.tag`；改字或清空就好，不用改程式
- **霧**：`config.json` 的 `looks.scenery`，只有放鬆模式用。`haze`、`mist` 都是 0.15，40 公里外的大武山才看得清楚。玩家「霧」的設定是跟別的模式共用、預設「濃」，所以進島時不套用；在島上重新選一次才算
- **遠處的海**：圖磚只到幾百公尺外，再遠只有地面，平常被霧蓋住；放鬆模式把遠處高度 0 的地畫成海（`src/app/three/farSea.ts`），別的模式的 shader 不變
- **街區和登山步道**（#1194）：廟埕、老街、溪邊、港口、登山步道到山頂，照原樣搬過來的建築和細地形在 `src/resources/reserved/town/`，怎麼搬、怎麼改在 `docs/scenery-areas.md`。島上的人和動物在 `folk.json`，照天空的時刻出現（同一份文件「人和動物」）。河道和瀑布也在那裡，地圖檔沒有；地圖檔的碼頭和步道不載（`vectorReader.ts`）
- 看圖：`REAL=1 SEA_LEVEL=1 QUERY=mode=relax node tools/preview.mjs …`，島的檔直接讀這個資料夾

### 全台海域浮潛（#1208）

- **哪裡**：只有放鬆模式：雲蓮島（周圍所有的海，含小琉球）、出生點的綠島海邊和其他海岸。舊網址 `?mode=dive` 等同 `?mode=relax`（首頁原本的「浮潛」併進「放鬆」，#1248）。別的模式不變。
- **什麼算海**：切圖時 worker 用 mapmoor `Coast.getSea`（≥ 0.95）記每格圖磚 64×64 的海（`tile.sea`），河和湖不算；海面高度 3 公尺以下的寬河口、瀉湖會算海。
- **多深**：島的範圍用自己的海底高度；其他地方地圖沒有海底，照離岸距離算（`scenery.snorkel.sea.profile`），岸邊地勢高就深得快（`lib/scenery/sea.ts`）。超過 `reefDepth` 不鋪礁。
- 海底只鋪在人周圍 90 公尺，走遠重鋪。#1118 的水下世界：每個海域都有，雲蓮島的地圖範圍內只有東岸（#1226）。

### 東岸浮潛（#1032）

- **哪裡**：`config.json` 的 `scenery.snorkel`：礁岸線 `reef`（島的本地公尺）兩側 `reach` 公尺內。走進海裡自動涉水→漂起，走回岸上就站起來；漂著時不能游出這個範圍。別處的海照 #1208
- **身體**：partmoor `swim`（眼睛高度）。可調的數字填在 `scenery.snorkel.swim`，開著 `hold`（#1122）：水下放開就停在原深度，不限時間。看哪裡游哪裡（水面上要低頭超過約 20 度才潛下去）；「上升」「下潛」鈕（鍵盤 E 上、Q 或 Space 下）。到水面回到漂浮，不穿海底
- **接線**：`controls/snorkel.ts`（`FreeControlsNavigator` 的 `Swimmer`），只有放鬆模式會建
- **海底**：地圖的海只是平地，`three/seabed.ts` 用 `getIslandFloor` 鋪一片海底（模型庫的沙、岩貼圖），只在頭入水時畫。水下聲音用 partmoor `underwater`
- **水下世界**（#1118）：有 WebGPU 的電腦和手機，站在水邊（上島的碼頭、綠島的沙灘就是）就在背景備好 `abyssal-garden/` 的水下世界（同網域 iframe），眼睛一入水淡入過去、遊戲暫停；還沒備好先在下面那片海底游（畫面上寫進度），備好再換；浮到水面回原地，離水遠了才放掉；手機把長好的世界存在瀏覽器裡，第二次起直接讀（#1281）；WebGL2、載入失敗、記憶體太小或當掉過的手機用上面那片海底。開關是 `scenery.snorkel.garden.on`，做法在 `abyssal-garden/README.md`
- **水下畫面和生物**（`three/reef/`，放鬆模式才載入）：水色、光紋、從下看的水面用 partmoor `underwaterview`；兩群魚和魟魚用 `shoal`（靠近會散開）。珊瑚、扇形珊瑚、海綿、海草、礁石一叢一叢長（`scatter.ts`），只擺游泳者 42 公尺內的
- **夜裡的手電筒**：光隨距離變強，貼著石頭會照成死白。在水下（`lib/game/flashlightBeam.ts`）燈源退到眼睛後方 1.5 公尺、亮度剩三成
- **換模型**：`scenery.snorkel.life` 每種填 `models` 裡的名字，或一串 `{"model", "size"}`（#1314）：有幾種就混著長，`size` 是照實際大小放大幾倍，魚是一種一群。電腦 11 公尺內用近級，較遠和手機用 `_far`；手機擺的數量較少（`PhoneShare`），三角形總數只比暫代品時多約 4%。留空、或模型都載不到，就用 `standIns.ts` 程式產生的暫代品（移植自 abyssal-garden，MIT，授權全文在檔頭；海草和礁石是本庫自寫）：現在只剩扇形珊瑚、兩種海綿、礁石、魟魚，模型庫還沒有。暫代品電腦 22 公尺內用原作的分段，手機用少分段。綠蠵龜沒有暫代品（`life.turtle` 留空就沒有龜），用 `shoal` 的 `createManta` 游，`rigid` 讓龜殼不彎；在水底附近和水面之間來回（換氣），靠太近會游開。#1118 的水下世界裡的魚和海龜另外設在 `scenery.snorkel.garden.life`（#1314，`abyssal-garden/README.md`）
- **顏色**（#1314）：同一行可加 `tint`（顏色乘幾倍 [紅, 綠, 藍]，補回水吃掉的）和 `even`（0～1，花紋往平均色靠多少，腦紋珊瑚用）。模型庫的珊瑚會避開桶狀海綿。
- **看舊的**：網址加 `sealife=old`，兩種水下都照原本的魚和暫代品，也沒有海龜。對照：`?mode=relax&nostats=1` 和 `?mode=relax&nostats=1&sealife=old`。

## 房子

OpenStreetMap 只畫了台灣一部分的房子，其餘用 [Overture Maps](https://docs.overturemaps.org/guides/buildings) 的輪廓補（mapmoor 的 `tools/map/footprints.py`，切圖時每次抓最新版）。

- 補的那包是 Shi 等人從衛星圖辨識的東亞房子，[CC BY 4.0](https://doi.org/10.5281/zenodo.8174931)，可商用，要標出處；整份地圖仍是 ODbL。畫面右下角兩個都有標，不能拿掉
- 碰到 OpenStreetMap 已經畫的房子就不補；補的編號從 4000000000 開始（超過 2^32 網站會只剩影子）
- 只有輪廓，沒有樓高，樓層是 mapmoor `buildingStyle.ts` 猜的。太新的房子可能沒有
