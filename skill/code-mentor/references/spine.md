# 主線、閱讀順序、機制與圖

流程第 4.5 步讀一次；第 4.55 步的閱讀順序也在這一份。要畫圖或寫 `mechanisms` 時也讀這一份。

## 主線（`spines`）

讀者要先看到整條路，再選一段放大看。站是一段一段的；主線把一次操作串成一條。讀完一條主線，讀者要能不看資料答出：流過哪幾個檔案、寫進哪些表、失敗時會留下什麼。

- **閱讀順序**：功能總覽 → 主線（每條約 5 分鐘）→ 站（需要細節才讀）。報告會在功能總覽頂端寫出這個順序。
- 一條主線 = 一個會寫入資料的使用者操作，從按鈕講到資料表。只讀的操作（清單、檢視）不寫主線，用站的 `chain`。
- 固定四段：`diagram`（每個節點標模組與檔案）、`steps`（每步連到站）、`example`（同一個具體例子的每張表那一列，標出串接的值）、`failure`（哪一步失敗、留下什麼、怎麼補救）。最後一題 `recall`。
- **出處規則**：步驟、範例列、失敗路徑的每一項都要有 `ref`（`hunkId:line`，格式同註解的 `see`），指到證明這件事的程式行。diff 看不到的事（另一個模組的交易會不會回滾、某張表的其他欄位）不要推論成事實，標 `unverified: true`，報告顯示「未驗證」。寧可標未驗證，也不要寫得像確定。
- 主線講過整條鏈的站，`chain` 可以縮成「本站是主線 p1 第 N 步」，不要重寫一次。
- **簡圖規則**（`diagram`）：
  - 節點 label 只寫「模組＋動作」，例如「② Customer 開帳號」，不超過 12 個字。
  - 邊 label 只寫編號，或留空。
  - Handler 名稱、檔案 id、寫入的表放在 `steps`，不放進圖。
  - 節點超過 6 個，或圖裡有分支或失敗路徑時，另外用 `diagram-design` 畫 sequence 圖，存到 `diagrams/`，填進 `diagramFile`。
  - `check` 在節點 label 超過 24 字、邊 label 超過 12 字、或一個節點連出超過 3 條都有 label 的邊時警告。

### 欄位

```json
"features": [{ "title": "管理申報帳號", "spines": ["p5", "p6"], "stations": ["s7", "s8"] }],
"spines": [{
  "id": "p1", "title": "送出申請：從按鈕到資料表", "text": "（選填）一兩句開場",
  "diagram": { "type": "flow", "nodes": [{ "id": "a", "label": "① 前端送出", "kind": "focal" }], "edges": [] },
  "diagramFile": "（選填）diagrams/p1-apply.html",
  "steps": [{ "file": "f12", "module": "前端", "does": "按送出，POST /api/apply", "writes": "", "station": "s3", "ref": "f12#2:40" },
            { "file": "f20", "module": "Account", "does": "建帳號", "writes": "Account（新增一列）", "station": "s3", "ref": "f20#1:55" }],
  "exampleCase": "以王小明（A123456789）申請為例",
  "example": [{ "table": "Account", "op": "新增", "row": "Id=101, Name=王小明", "link": "Id → Apply.AccountId", "ref": "f20#1:55" }],
  "failure": [{ "when": "第 2 步建帳號失敗", "leaves": "Apply 已寫入、Account 沒有", "fix": "重送會再建一次", "unverified": true }],
  "recall": "不看資料，說出送出申請流過哪些檔案、寫了哪些表。", "recallAnswer": "（選填）答案"
}],
"noSpine": "（選填）教學等級有 SaveChanges 卻不需要主線的原因，例如只有 seed"
```

- `spines`：「主線」分頁（緊接在功能總覽之後）。
  - `steps[]`：`file`（檔案或 hunk id）、`module`（所在模組）、`does`、`writes`（寫入哪張表，沒寫入留空）、`station`（對應的站 id，必填）、`rule`（這一步遵守的業務規則 id，字串或陣列，見 `plan.md` 的 `rules`）。每個 `writes` 非空的步驟都填 `rule`；沒填時 `導讀`／`教學` 的 `check` 警告。報告在這一步顯示「為了：Rn …」，點了跳回規則。
  - `example[]`：同一個具體例子，每張表最後新增或修改的那一列。`table`、`op`、`row`、`link`（靠哪個值串到別的表）。`導讀` 等級可省略。
  - `failure[]`：`when`、`leaves`（會留下什麼）、`fix`（怎麼補救）。
  - `recall`：一題重述題，讀者不看資料回答；`recallAnswer` 選填。
  - `features[].spines`：一個功能可以有多條主線，例如「管理申報帳號」底下有「編輯」和「停用／啟用」。功能總覽先連每一條主線，再連站。舊的 `spine`（字串）仍可用，等於只有一條；兩個都填時 `check` 報錯。每條主線都要掛在某個功能下，沒掛的 `check` 警告。
  - 每一步的 `station` 填**這個功能**的站（功能的 `stations`、它們的子站或主站）。用到別的功能已經講過的零件（例如審核視窗、寫審核紀錄）時，在那一站設 `"shared": true`：它只在第一個用到它的功能裡講解，報告的站標題與主線步驟旁會顯示「共用」。
  - 寫完主線先跑 `check`，處理「不屬於功能的站」這條警告：多半是步驟標錯站。同一條主線有 3 步以上不屬於功能時是錯誤。
- `noSpine`：`教學` 等級程式有 `SaveChanges` 卻沒有 `spines` 時 `check` 報**錯誤**；寫入不是使用者操作（seed、腳本）時，填這個欄位說明原因。
- `spines[].diagramFile`、`mechanisms[].diagramFile`（選填）：用 `diagram-design` 畫的細節圖，例如 `"diagrams/p1-confirm.html"`。報告在簡圖下方加「開啟完整圖」連結；有 `diagramFile` 時可以不寫 `diagram`。路徑規則同 `plan.md` 的 markdown-lite 連結。

## 閱讀順序（`readingOrders`）

- 功能、主線、站預設依「**確認需求**」排序：先排主要任務的成功路徑，再排分支和失敗結果。共用零件（`shared` 站）在第一個用到它的流程裡講解。
- 「**修改程式**」的排序：先看共用零件，再看用到它的流程。**有 2 條以上主線時，兩種順序都要寫**（`導讀`／`教學`；`check` 會警告）。讀者一份報告有兩種用途：確認功能對不對，和接手修改程式。
- 只寫 `spines` 的順序。功能、情境、站的順序由主線推出來，不另外寫，避免三份清單互相矛盾：
  - 功能依它最前面那條主線的位置排；沒有主線的功能留在原位。
  - 情境依它最前面那條主線排，情境之內主站依主線排，子站跟著主站；沒有主線經過的站留在原位。
  - 站和功能的 id、編號、內容在每種順序裡都一樣，只是排列不同，所以「站 3」永遠指同一站。

```json
"readingOrders": [
  { "id": "verify", "label": "確認需求", "default": true, "why": "先看主要任務的成功路徑，再看分支與共用零件", "spines": ["p2", "p3", "p1", "p5", "p6", "p8", "p9", "p4", "p7"] },
  { "id": "maintain", "label": "修改程式", "why": "照開發順序：先看共用零件，再看用到它的流程", "spines": ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"] }
]
```

- 只有 1 條主線時不寫 `readingOrders`，直接把 `spines`、`features`、`scenarios` 照「確認需求」排好。
- **什麼時候寫**：寫完所有主線（`spines`）之後。主線的 id 此時才確定，兩種順序只是重排這些 id。
- **共用站 `shared: true`**：兩個以上功能的主線都走到同一個站，就在 `guide.json` 那一站標 `shared: true`（`check` 會逐站列出沒標的）。它只在第一個用到它的功能講一次。
- 報告在功能總覽與主線分頁頂端顯示切換鈕，讀者的選擇記在瀏覽器。`guide.md` 依 `default` 的順序輸出。
- `check`：每種順序的 `spines` 要列出全部主線、不可重複、不可指到不存在的主線；寫了 `features` 或 `stations` 報錯；`default` 最多一個。

## 機制（`mechanisms`）

寫不寫照 `SKILL.md`「每一級寫什麼」。報告把機制顯示在「邏輯與機制」分頁的最前面，邏輯導讀在後。

```json
"mechanisms": [{
  "id": "m1", "title": "...", "problem": "...", "text": "...", "hunks": [], "notes": [],
  "diagram": {
    "type": "flow|state",
    "nodes": [{ "id": "a", "label": "Draft", "kind": "normal|focal|external|pending" }],
    "edges": [{ "from": "a", "to": "b", "label": "上傳", "dashed": false }]
  }
}]
```

## 圖（`diagram-design`）

- 有 `diagram-design`：只在使用者要求「架構圖」「sequence 圖」或一站的機制用文字講不清楚時，才用它畫圖。用 `diagram-design` 畫的圖存在工作資料夾的 `diagrams/`（和 `index.html` 同一層）。主線與機制用 `diagramFile` 指向它；站內用 `[說明](diagrams/xxx.html)` 連到它。報告內建的 `diagram` 只當簡圖，用來讓讀者一眼看出順序。不要把它的 HTML 貼進 `guide.json`。
- 沒有 `diagram-design`：用 `guide.json` 的 `mechanisms[].diagram`（flow／state）。migration 的資料表圖由工具自動產生，不必另畫。
