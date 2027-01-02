# 授權盤點（2026-12-25，#8）

名稱、劇情文字、招牌角色、音樂、主視覺保留權利，不在 MIT 裡，見 [`../LICENSE-RESERVED.md`](../LICENSE-RESERVED.md)（#304）。

結論：貼圖和模型已是自己的或 CC0。別人的免費伺服器已照 #41 的決定改（#80），只剩補給點換自己的 R2。這是工程盤點，不是法律意見。

## 檔案（src/resources 和打包內容）

| 檔案 | 來源 | 授權 | 商用 |
|---|---|---|---|
| `textures/surfaces`、`buildings` | 自己畫（meshmoor `tools/surfaces/`）或 meshmoor 材質；本次在空資料夾重跑過，都產得出來 | 自己的／CC0 | 可 |
| `models/`、`models.json`、`houseParts.json`，以及執行時從 models.jovenven.com 抓的模型、貼圖 | meshmoor | CC0 | 可 |
| `placeholders.json` | 由上面的貼圖產生 | 同原圖 | 可 |
| `images/favicon.png` | 本專案換過 | 自己的 | 可 |
| `colors.json`、其他程式 | Streets GL 與本專案 | MIT（`LICENSE` 保留） | 可，附聲明 |
| `partmoor/` | 自家；內含 nipplejs 1.0.4；`water` 的 `clearWaterNodes` 移植自 Cozywater（聲明在 `partmoor/NOTICE`） | MIT | 可，附聲明 |
| `partmoor/look/concrete.js` 的近景立體（水泥 `concreteClose`，#1375；土 `soilClose`、柏油 `asphaltClose`、路磚和石板 `pavingClose`、碎石和道碴 `gravelClose`，#1420；共用的 `createConcreteGrit`） | 改寫自 [GroundsJS](https://github.com/maxliebscher/GroundsJS) `8313d356eb0eb00d8fe7a4a8529641349895d24f`，只有程式，沒有收它的貼圖、字型、影片、圖片；改了什麼寫在 partmoor 的原始檔開頭。聲明在 `partmoor/look/NOTICE`，全文在 `partmoor/look/groundsjs.LICENSE`，網站上是 `/licenses/groundsjs.txt`。遊戲執行時算出來的顆粒圖也是它的衍生物，**不可以放進 meshmoor**（整庫 CC0） | Apache-2.0，Copyright 2026 Max Liebscher | 可，附聲明和全文 |
| `partmoor/sea/seawaves.js`（會起伏的海） | 移植自 [web-ocean](https://github.com/Noniv/web-ocean) `a07c7fd`，改寫過。聲明在 `partmoor/sea/NOTICE` | MIT，Copyright (c) 2026 Maksymilian Dendura | 可，附聲明 |
| partmoor 的 `surf`（浪拍岸，#1400；不在這個庫，走到海邊才從線上版載入） | 移植自 [three-waterworks](https://github.com/voyager-so/three-waterworks) `30473b0` 的海岸部分，改寫過，泡沫的圖是執行時算的。聲明在檔頭和 `partmoor/NOTICE` | MIT（原作 MIT 或 Apache-2.0 擇一），Copyright (c) 2026 three-waterworks contributors | 可，附聲明 |
| `abyssal-garden/` | [Noniv/abyssal-garden](https://github.com/Noniv/abyssal-garden) `a596354`，原樣整包（#1118），打包時改它的載入方式（`abyssal-garden/README.md`）；`bridge/` 是自己的 | MIT，Copyright (c) 2026 Maksymilian Dendura | 可，附聲明 |
| `mapmoor/` | 自家；路面材質規則源自 Streets GL（聲明在 `mapmoor/NOTICE`），沒有別的套件 | MIT | 可，附聲明 |
| Google Fonts 的 Inter（`src/index.html` 連外） | Google | SIL OFL 1.1 | 可 |

### 風景列車的軌道和車站（#1163）

`src/resources/train/`（`line.json`、分段的 `seg-*.bin.gz`）是 `tools/train/convert.py` 執行 [pondahai/train_sim](https://github.com/pondahai/train_sim)（鎖 `4be6a36a4fbad5b95e253a68522c0f03d9e6e4cd`）自己的程式，把民權西路到淡水的軌道、車站、高架橋、隧道牆轉出來的形狀。最後由 `tools/train/tracks.py` 把兩條鋼軌線換成軌道中線、拿掉軌下平板、分出高架護欄（#1282），道床和鋼軌由遊戲沿中線畫。`tools/train/stations.py` 再把車站的面分給 meshmoor 的材質，門、長椅、牌子、橫樑換成 meshmoor 的模型（#1328），`tools/train/concrete.py` 把橋墩改成水泥材質（#1392）。

- 形狀：MIT，Copyright (c) 2025-2026 彭大海（全文在 `partmoor/rail/vendor/train_sim.mjs` 開頭）。
- 裡面的地圖資料：© OpenStreetMap contributors，ODbL。
- 沒有收對方的任何圖和音檔；貼圖是 meshmoor 的（軌道、碎石、護欄、車站在 `base/textures/railway/`，地磚在 `base/textures/paving/`，CC0）。
- 不進 meshmoor（那裡是 CC0）。
- `partmoor/rail/`：partmoor 的 `rail`（MIT），裡面有對方 `web/viewer.js` 的原樣片段。
- `src/resources/landmarks/`（#1356、#1434）：關渡大橋、淡江大橋、圓山舊兒童樂園的摩天輪和旋轉木馬。同一個 commit，`tools/train/landmarks.py` 呼叫對方自己的 `scene_parser.py`、`renderer.py` 轉出來；形狀 MIT，平面位置 © OpenStreetMap contributors（ODbL）。一樣沒有收對方的圖：水泥用 meshmoor 的（CC0），其他是純色，木馬、星芒的輪廓是自己寫的。

起站代號（網址 `?train=<代號>` 直接站在那站月台；只寫 `?train` 從關渡開始；清單在 `src/resources/config.json` 的 `train.starts`）：

| 代號 | 站 |
|---|---|
| `minquan` | 民權西路（地下月台） |
| `yuanshan` | 圓山 |
| `jiantan` | 劍潭 |
| `shilin` | 士林 |
| `zhishan` | 芝山 |
| `mingde` | 明德 |
| `shipai` | 石牌 |
| `qilian` | 唭哩岸 |
| `qiyan` | 奇岩 |
| `beitou` | 北投 |
| `fuxinggang` | 復興崗 |
| `zhongyi` | 忠義 |
| `guandu` | 關渡 |
| `zhuwei` | 竹圍 |
| `hongshulin` | 紅樹林 |
| `tamsui` | 淡水 |

怎麼坐（#1283）：上車就是乘客，車自己開，每站停 `train.dwell` 秒，到終點折返；V（手機按鈕）換車窗／車頭。站著等人的車不會自己開走。要自己開：`config.json` 的 `train.drive` 改 `true`，或網址加 `drive`（例如 `?train=shipai&drive`）。

車廂和聲音（#1327）：都是 meshmoor 的（CC0），沒有用參考專案的車、圖或錄音。車廂 `vehicles/rail/metro_*`，聲音 `base/sfx/vehicle/rail_*`（程式合成）；多大聲、多高照 partmoor `rail`。

形狀分段下載（約 1.4 公里一個檔），開到附近才抓、走遠放掉；前面的軌道還沒到就停在原地。

## npm 套件（`dependencies` 含間接）

授權讀自各套件的 package.json；裡面包了別人編好的程式的（wasm 之類），還要查內容物，不能只看外層。沒有查到含 GPL 的套件，打包結果裡也沒有 wasm。

| 授權 | 套件 |
|---|---|
| MIT | react、react-dom、recoil、astronomy-bundle、react-icons、react-loading-skeleton、polybooljs、@proc-geo/core（算屋頂骨架，#1115）、loglevel（它用到的）等 |
| ISC | earcut、polylabel 等 |
| BSD | pbf、simplify-js、suncalc（README 寫 BSD） |
| Unlicense | robust-predicates |
| Boost 1.0 | clipper-lib（算路面形狀，#197） |

### 屋頂骨架：straight-skeleton 換成 @proc-geo/core（#1115，2026-12-31）

**換掉的原因**：`straight-skeleton` 外層的 TypeScript 是 MIT，但套件裡的 wasm 是 CGAL 編成的，CGAL 這部分是 **GPL-3.0-or-later**（或另買商業授權）。

- 套件自己說包的是 CGAL 的 straight skeleton：<https://cdn.jsdelivr.net/npm/straight-skeleton@3.0.0/README.md>。
- 遊戲鎖的 2.0.1 和最新的 3.0.0，wasm 完全相同（SHA-256 `e7d26b89…7467`）。裡面的型別名稱有 `CGAL::Straight_skeleton_2`、`Straight_skeleton_builder_2`、`Trisegment_2`（GPL），以及 `Epick`、`Interval_nt`、`Simple_cartesian`（LGPL），還有 Boost 1.81（Boost 授權）。
- 檔頭寫 `SPDX-License-Identifier: GPL-3.0-or-later OR LicenseRef-Commercial`（看的是 CGAL 5.6 的 `Straight_skeleton_2.h`、`Straight_skeleton_builder_2.h`、`create_straight_skeleton_2.h`）。
- CGAL 的說明：用到 GPL 那部分的軟體，散布時自己的原始碼也要照 GPL 給：<https://www.cgal.org/license.html>、<https://doc.cgal.org/6.1/Manual/license.html>。
- **不清楚**：套件用的是 CGAL 哪一版，wasm 裡沒有寫。CGAL 從 4.0 起都是 GPL／LGPL，所以不影響結論。

**換成** `@proc-geo/core` 0.3.0（<https://github.com/buchananwill/procedural-geometry-ideas>）：

- MIT，Copyright (c) 2026 Shipborn Software Solutions LTD。純 JavaScript，沒有 wasm，只多帶 `loglevel`（MIT）。
- 打包好的檔裡找不到 CGAL、GPL 或移植自別人程式的字樣；它的 `NOTICE.md` 只提到一塊取自 mapgen4（Apache-2.0）的示範地形，沒有打包進遊戲。
- 只有一位維護者、還在 0.x，所以版本鎖死；升級要重跑 mapmoor 的 672 組屋頂（`docs/d3.md`）。
- 結果轉成屋頂要的樣子在 `src/lib/tile-processing/tile3d/builders/straightSkeleton.ts`。

沒選的：`straight-skeleton` 1.1.0（純 TypeScript，移植自 Apache-2.0 的 C# 版）2424 種輪廓有 13 種算壞；`@matthewjacobson/str8` 也是 CGAL。

另外打進網站的開發套件：three（MIT，`/street/`）、pmtiles（BSD-3-Clause）。

react-icons 的圖示各有授權：Ant Design、Ionicons、Feather 是 MIT；Material、Grommet 是 Apache-2.0；**Font Awesome、IcoMoon 是 CC BY 4.0（IcoMoon 也可選 GPL），要標出處**（#42）。

## 地圖與高度資料

| 資料 | 授權 | 商用 |
|---|---|---|
| OpenStreetMap、Overture 房子輪廓 | ODbL（畫面右下角標示不能拿掉） | 可，相同方式分享 |
| Shi 等人東亞房子 | CC BY 4.0 | 可，已標出處 |
| 內政部 20 m DTM | 政府資料開放授權第 1 版 | 可，已標出處 |
| ESA WorldCover 2021 v200（圖上沒標的樹林，mapmoor#121） | CC BY 4.0，要用官方指定的標示文字 | 可，已標出處 |
| 農業部 第四次森林資源調查全島森林林型分布圖（樹林種哪種樹，mapmoor#141） | 政府資料開放授權條款第 1 版，要用條款附件的標示文字 | 可，已標出處 |
| Sentinel-2 L2A 2025～2026（港區地面的深淺，#1395；算好的數字在 mapmoor `docs/tones.md`） | Copernicus 免費、可商用、可改作，要標「Contains modified Copernicus Sentinel data」 | 可，已標出處 |
| 中央氣象署 測站年平均雨量（牆多潮，#1395） | 政府網站資料開放宣告：可重製、改作，要註明出處 | 可，已標出處 |
| Terrain Tiles（DTM 缺的地方） | 各來源不同，見下 | 可，要標出處 |
| Open-Meteo 風浪（海，#1293） | 資料 CC BY 4.0；免費版只限非商用 | **不可**：有廣告或收費前要換付費版，或把 `config.json` 的 `sea.live` 關掉。已標出處 |

### Esri Terrain3D（#22 第 1 步）

結論：**不能當成可免費商用**。程式現在不登入、不帶金鑰直接抓 `elevation3d.arcgis.com`。

- Esri 的說明寫這些高度服務「free for users with an ArcGIS Online subscription account」，要登入；商用要看主合約：<https://desktop.arcgis.com/en/arcmap/latest/manage-data/raster-and-images/faqs-for-world-elevation-services.htm>
- 主合約（查到的是 2015 年版）：使用者要是授權的人（匿名使用者另有適用條件），要標示 Esri：<https://www.esri.com/content/dam/esrisites/en-us/media/legal/ma-translations-2015-12/english.pdf>
- Terrain 3D 項目頁（這次讀不到內文，沒核對）：<https://www.arcgis.com/home/item.html?id=7029fb60158543ad845c7e1527af11e4>

**已換掉（#22 第 2、3 步）**，改用下面的 Terrain Tiles。

### Terrain Tiles

AWS 開放資料 `elevation-tiles-prod`（<https://registry.opendata.aws/terrain-tiles>），不用帳號和金鑰。授權跟著各來源：<https://github.com/tilezen/joerd/blob/master/docs/attribution.md>。台灣一帶主要是 SRTM（公有領域）和 ETOPO1（公有領域）；台灣以外有些來源是 CC BY 或類似條款，要標出處，畫面右下角的「Terrain Tiles」連到該清單。收費前若開放台灣以外，要把出處全文放進授權聲明頁（#42）。

## 執行時連到的服務（#41）

2026-12-25 決定，一律不用付費服務。#80 已照決定改程式（第 4 項切補給點放自己的 R2 還沒做，`needs-owner`）。

| 服務 | 現在用在哪 | 條款 | 決定 |
|---|---|---|---|
| Open-Meteo（只有 `functions/api/weather.js` 去問） | 真實天氣（#1336），海的風浪（#1293） | 免費版只限非商用；資料 CC BY 4.0，用到的畫面要放來源連結：<https://open-meteo.com/>（`docs/weather.md`） | 來源放在畫面右下角、關於和授權頁；有廣告或收費前換付費版，或把 `config.json` 的 `sea.live` 關掉 |
| tiecuo-map、models.jovenven.com | 自己的地圖、模型 | 自己的 | 保留。地圖只用自己的圖資：台灣以外空白、R2 掛了沒有備援（#80 拿掉別人的圖磚備援、時間戳和飛機資料） |
| nominatim.openstreetmap.org | 搜尋、存地點時查地名 | 全站合計每秒 1 次、禁自動完成、要能不更新程式就關掉、可能隨時停：<https://operations.osmfoundation.org/policies/nominatim/> | **保留**（#80 已改）：按 Enter 才查，不做自動完成；`src/app/Config.ts` 的 `NominatimEnabled` 設 `false` 就不問（搜尋只剩座標、存地點不查地名），不用改程式邏輯 |
| tile.openstreetmap.org | 2D 地圖 | 商用沒有禁止，但不保證可用、可能直接擋；要有 OSM 標示和 Referer，不能預抓：<https://operations.osmfoundation.org/policies/tiles/> | **保留**：免費、只抓畫面上的。被擋就拿掉 2D 底圖 |


收費前要做完：補給點換自己的 R2，再看一次各家條款。

首頁招牌的字：Yuji Boku（SIL OFL 1.1，Copyright 2021 The Yuji Project Authors），打包時由 `tools/title.js` 抽出 `title` 用到的字的外框。

招牌上的字：Noto Sans CJK TC Black 的外框（SIL OFL 1.1），`tools/sign_glyphs.py` 轉成 `tools/built/signGlyphs.json`。

### 自拍的去背（#1405）

[@mediapipe/selfie_segmentation](https://www.npmjs.com/package/@mediapipe/selfie_segmentation) 0.1.1675465747，Google 官方套件，Apache-2.0，可商用。

- 程式、執行檔（wasm）和模型（`selfie_segmentation.tflite`，249 KB）都在同一個套件，授權寫在它的 `package.json`；用到的函式庫有 TensorFlow Lite、XNNPACK 等，沒有查到 GPL。
- **不隨網站打包**：玩家按了自拍、同意開鏡頭後，瀏覽器才從 jsDelivr（備援 unpkg）抓這個固定版本，傳輸約 2 MB。每個檔比對雜湊（partmoor `cutout` 的 `CUTOUT_FILES`），不對就不執行。
- 沒有用較新的 `@mediapipe/tasks-vision`：它要另外抓模型檔，1.x 版的說明寫會把使用數據送回 Google。
- 測試用的假鏡頭影片是 meshmoor 的人物模型（CC0）算出來的，不是真人。

按快門那一張的去背（#1441，partmoor `portrait`），同樣不隨網站打包、開了自拍才抓、鎖版本、比對雜湊：

- 模型 [MODNet](https://github.com/ZHKKKe/MODNet)，Apache-2.0。ONNX 檔是 [Xenova/modnet](https://huggingface.co/Xenova/modnet) 的 `model_fp16.onnx`（SHA-256 `25f165da9bfd30830a575f1f0490f1acd995975cb349bc02f3d79332e1fe5cf6`，兩邊對過相同），從 npm `@newbiecheng/no996-models-vision` 0.2.0 抓，套件裡附授權全文。
- 執行 [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web) 1.22.0（Microsoft），MIT。只用處理器版，不回報使用數據。
