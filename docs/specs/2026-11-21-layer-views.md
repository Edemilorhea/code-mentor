# Spec：分層檢視（整體／前端／後端／資料模型）與細部說明

- 日期：2026-11-21
- 版本：v2（依 11/21 抗辯審查 CM-LAYER-A／B 修改）
- 狀態：待實作
- 範圍：code-mentor 套件（skill、check、build、報告模板）。不含 opencode-assets 打包、兩個版面遮擋問題（另一個 commit）。

## 1. 目標

一份報告提供四種檢視，由頁面上方的下拉選單切換：

| 檢視 | 顯示的檔案 | 顯示的說明 |
|---|---|---|
| 整體（預設） | 全部 | 核心說明（core） |
| 前端 | 前端檔案，加上前端的資料模型檔 | core + 細部（detail） |
| 後端 | 後端檔案，加上後端的資料模型檔（含 migration） | core + detail |
| 資料模型 | 全部資料模型檔 | core + detail |

細部說明寫給第 5.1 節的「預設讀者」。例如 `statusOrder` 為什麼是數字、四個 `useState` 各自控制畫面上的什麼。

時間目標：19 檔、+1,788 行的分支在「教學」等級，從下指令到報告產生 ≤ 15 分鐘，上限 20 分鐘。

## 2. 不做的事

- 不分輪產生。core、detail、`chain` 在同一站一次寫完；四種檢視只在報告上篩選。
- 不預設開啟「模擬讀者檢查」（第 6.4 節），使用者要求時才跑。
- 不篩選「機制」與「邏輯導讀」分頁，兩者在四種檢視都完整顯示。
- callout 不分 core／detail。
- 不改 `collect`、`diff.json` 的格式。

## 3. 檔案分類

### 3.1 分類值

| kind | 包含 |
|---|---|
| 前端 | 畫面、hook、service、utils、樣式 |
| 後端 | Controller、Query、Command、Handler、Policy、DI 註冊 |
| 資料模型 | 前端的 model／interface／schema；後端的 Entity、DTO／View、enum、EF Configuration、DbContext；migration、ModelSnapshot、SQL |
| 其他 | 文件、設定，以及不屬於上面的檔案 |

舊值 `資料庫` 一律視為 `資料模型`。

### 3.2 資料模型檔屬於哪一邊

用副檔名判斷：`ts`／`tsx`／`js`／`jsx`／`vue` 是前端，其他是後端。不另設欄位。

一個檔案只屬於一個 kind。同一檔同時有 interface 和元件（例如 `.tsx`），歸到它主要的那一類（元件 → 前端）。這是已知限制。

### 3.3 工具怎麼猜

`templates/js-app.js` 的 `kindOf0` 只認明確的命名，不用寬鬆子字串：

| 規則 | 例子 |
|---|---|
| 檔名 `*.model.ts`、`*.models.ts`、`*.schema.ts`、`*.types.ts` | `authorized-natural-person.model.ts` |
| 目錄 `models/`、`dtos/`、`entities/` | `Domain/Entities/CompanyScuser.cs` |
| 檔名 `*Dto.cs`、`*Views.cs`、`*Entity.cs` | `AuthorizedNaturalPersonViews.cs` |
| EF 設定：目錄 `Configurations/` 底下的 `*Configuration.cs` | `CompanyScuserConfiguration.cs` |
| 既有規則：`migrations/`、`ModelSnapshot`、`DbContext`、`sql`／`prisma` | |

不比對 `model`、`configuration` 子字串，避免 `useModelForm.ts`、`ServiceConfiguration.cs` 被誤判。猜錯時，skill 規定 AI 用 `kinds` 或 `files[path].kind` 指定（既有規則，把「資料模型」加進去）。

## 4. `guide.json` 新增欄位

| 欄位 | 位置 | 型別 | 說明 |
|---|---|---|---|
| `chain` | 站 | string，選填 | 呼叫鏈文字，多行，照原樣顯示 |
| `tier` | 行註解 | `core`／`detail`，選填，預設 `core` | `detail` 只在前端／後端／資料模型檢視顯示 |

`chain` 範例：

```
清單頁 useEffect
  → load()                    前端：AuthorizedNaturalPersons.tsx
  → service.getList()         GET /api/AuthorizedNaturalPerson
  → Controller.GetList        後端：api/webapi/AuthorizedNaturalPerson
  → Query.GetListAsync
       ├ ResolveAccessAsync   目前事業與 canManage（2-e）
       └ 組回應：quota/used/canManage/items
```

## 5. 寫作規則（SKILL.md 第 5 節）

### 5.1 預設讀者

讀者看得懂程式的大概意圖，但不熟這個專案，也不熟 TS／React／C# 的慣用寫法。除非使用者說明自己的程度，一律照這個假設判斷「要不要講、講到哪」。

### 5.2 註解要讓讀者看得懂，不只是「有寫」

每則註解要讓只讀報告、不翻 repo 的讀者回答：

1. **結果**：這段讓畫面或資料出現什麼結果？
2. **後果**：拿掉或寫錯會怎樣？（core 必答；detail 視情況）
3. **名詞**：裡面有沒有沒解釋的名詞或語法？

寫法規則：

- 不要把程式逐字翻成中文。「狀態欄轉成 0／1 字串」是翻譯；「數字小的排前面，所以已授權排在已註銷前面」才是結果。
- 專案名詞第一次出現時先用一句話定義，例如「`useTableSort`：共用的表格排序 hook，頁面告訴它每欄怎麼取值」。同一站內只定義一次。
- 引用其他站的東西時寫站號，例如「（見 2-e）」。

反例與正例（同一段 `sortAccessors`）：

| | 註解 |
|---|---|
| 不及格 | 頁面告訴 hook 每欄怎麼取值。狀態欄轉成 0／1 字串讓已授權在前。 |
| 及格 | `useTableSort` 是共用的排序 hook，它不知道每一欄的值在哪，所以頁面給它這張「欄位 → 取值方式」表。hook 一律用字串比大小，所以狀態先轉成 "0"／"1"：已授權是 0，排在已註銷（1）前面。漏掉某一欄，點那欄的標題就不會排序。 |

### 5.3 站內順序

每站的 `hunks` 依閱讀順序排：

1. 資料形狀：model、DTO、Entity、資料表。
2. 入口：畫面元件、Controller。
3. 順著呼叫鏈往下：service → Query／Handler → Policy。

前後端都有的站，前端在前，後端在後。

### 5.4 呼叫鏈

`導讀`、`教學` 等級：跨兩個以上檔案的站要寫 `chain`。`概覽` 不寫。

### 5.5 core 與 detail 的分界

| tier | 寫什麼 |
|---|---|
| `core` | 改了什麼、為什麼、核心方法的步驟。整體檢視只靠它就要讀得懂這次修改 |
| `detail` | 預設讀者讀到這裡會卡住、但整體檢視可以略過的地方 |

`detail` 必寫的程式型態：

| 型態 | 要回答 |
|---|---|
| 一組畫面狀態（`useState`、`ref`） | 每個值控制畫面上的什麼；初始值代表什麼 |
| 對照表、排序或比較函式（`statusOrder`、`sortAccessors`、`byStatus`） | 它決定畫面上的什麼結果 |
| 依序取值、預設值（`a \|\| b \|\| c`、`??`） | 取到哪一個、對畫面有什麼影響 |
| DTO／Entity 欄位 | 每個欄位的業務意思；可為 null 代表什麼情況 |
| EF 設定、索引、migration 步驟 | 這條限制擋住什麼資料 |
| 框架慣例（DI、屬性、裝飾器、Hook 規則） | 在這裡起什麼作用 |

`教學` 等級的 `detail` 另外補 `syntax` 註解（`as const`、相減排序、`[..3]`）。`導讀` 等級只講作用，不講語法。

detail 的範圍要用 `line`～`to` 框住整段，因為「只看重點」只露出有註解的範圍。

## 6. 產生流程（SKILL.md 第 3 節）

```
collect
  → 讀 references/guide-format.md（一次）
  → 規劃：站、hunks 順序（5.3）、kind，寫進 guide.json
  → 一站一站：show 這站的檔案
              → 寫 situation/purpose/did/change、chain、core 與 detail 註解
              → 局部存檔
  → 教學：logic，一次一個 section
  → check → build
```

### 6.1 存檔方式

- 規劃時，每站先留一個只有 `id`／`title`／`hunks` 的骨架。
- 寫完一站，用局部 Edit 只換掉這站的骨架，不整份覆寫 `guide.json`。整份覆寫會讓輸出量隨檔案變大而累加。

### 6.2 摺疊後接續

Magic Context 摺疊、需要重新載入 skill 時：

1. 重新載入 skill。
2. 跑 `check`，看哪些站還沒寫（沒有註解）。
3. 從第一個沒寫的站繼續。已寫完的站不再 `show`，也不讀整份 `guide.json`。

### 6.3 深度等級

| 等級 | core | chain | detail |
|---|---|---|---|
| 概覽 | 不寫行註解（現行） | 不寫 | 不寫；下拉選單只剩「整體」 |
| 導讀 | 寫 | 寫 | 寫，只講作用 |
| 教學 | 寫 | 寫 | 寫，加 `syntax` |

規模門檻先不設。第 11 節實測後，用「每個檔案平均幾秒」算出 20 分鐘內能做的規模，寫進 skill：超過時建議改用「導讀」。

### 6.4 模擬讀者檢查（選用）

使用者說「驗讀」，或要求「確保看得懂」時才跑：

1. 每站寫完後，派一個 agent 扮演預設讀者。只給它這站的文字、註解與對應的 diff，不給 repo。
2. 它對每則註解回答 5.2 的三個問題，答不出來的列出來。
3. 寫的人只補列出來的那幾則，然後換下一站。

每站多約 1–2 步，整份約多 3–5 分鐘。code-mentor agent 能不能派子 agent 尚未確認；不能時，改由寫的人自己照 5.2 的三題逐則檢查，並在回覆說明「未做獨立驗讀」。

### 6.5 讀者回報「看不懂」

報告上使用者按「看不懂」後貼回對話的文字（第 7.4 節），依 SKILL 第 6 節處理：

1. 用文字裡的站號與行號，只 `show` 那一段，只讀 `guide.json` 裡那一站。
2. 找出缺的那一步（名詞定義、步驟、順序）。
3. 只改那則註解（必要時加一則 detail），build。

## 7. 報告（模板）

### 7.1 下拉選單

- 位置：分頁列最左邊。它決定看到哪些內容，所以不放在「顯示設定」。
- 選項：整體、前端（N 檔）、後端（N 檔）、資料模型（N 檔）。0 檔的選項不顯示。
- 記住選擇：localStorage `dg.layer`。存的值在這份報告不存在時，退回「整體」。
- 報告完全沒有 `detail` 註解（舊報告或概覽）時，切到某一層顯示一行提示：「這份報告沒有細部說明，重新產生後才有」。

### 7.2 篩選規則

| 內容 | 整體 | 某一層 |
|---|---|---|
| 情境站 | 全部 | 只留含該層 hunk 的站；站內只顯示該層的 hunk |
| 側欄目錄 | 全部 | 跟著站一起篩 |
| 依檔案分頁 | 全部 | 只列該層檔案（資料模型檔依 3.2 同時出現在前端或後端） |
| 機制、邏輯導讀分頁 | 全部 | 全部（不篩） |
| 行註解 | `core` | `core` + `detail` |

`chain` 在四種檢視都顯示。

### 7.3 實作要點

- 在 `stationCard` 依目前檢視先過濾 notes，再交給 `mkBlock`。這樣「只看重點」的範圍、保留的列、是否進入重點模式都會跟著變，`js-diff.js` 的折疊邏輯不用改。
- `fillBlock` 的快取鍵加上目前檢視；切換檢視時把 router 的 `cur` 設為 null 再 `render()`（同 `fsort` 的做法）。
- 連結（`see`、`mapping`、`refs`）指到被篩掉的檔案或站時，先切回「整體」再跳過去。

### 7.4 「看不懂」按鈕

- 每則行註解右上角一個小按鈕「看不懂」。
- 按下後複製一行文字到剪貼簿，並顯示「已複製，貼回對話即可」：
  `看不懂：第 2-b 站「點欄位標題排序」 AuthorizedNaturalPersons.tsx L129–149（sortAccessors 那則）`
- 剪貼簿 API 不能用時（部分瀏覽器的 `file://`），改用隱藏 textarea 加 `execCommand('copy')`。

### 7.5 `chain` 的顯示

放在「我做了」下方、callout 上方。等寬字型、淡底框、保留空白與換行，不做 markdown。

## 8. `check` 與 `guide.md`

`check` 只檢查結構，**不判斷看不看得懂**；看不看得懂靠 5.2、6.4、6.5。

| 情況 | 等級 |
|---|---|
| `tier` 不是 `core`／`detail` | 錯誤 |
| `chain` 不是字串 | 錯誤 |
| `kind`、`kinds` 的值：接受 `前端`／`後端`／`資料模型`／`其他`，以及舊值 `資料庫` | 其他值是錯誤 |
| 有程式變更的站只有 detail、沒有 core 註解（整體檢視會空白） | 警告 |
| `導讀`／`教學`，站跨兩個以上檔案卻沒有 `chain` | 警告 |
| `概覽` 卻有 detail | 警告 |

`lib/build-md.mjs`：detail 註解前面加「（細部）」；站有 `chain` 時，在「我做了」後面輸出成 code block。

## 9. 抗辯審查處理紀錄

| 審查意見 | 處理 |
|---|---|
| A：新的分類規則會改變舊報告「依檔案」的分組（已查證） | 接受為預期差異，改寫第 11 節通過標準；分類規則收窄（3.3） |
| A：`check.mjs:86` 寫死分類，舊值 `資料庫` 會讓 build 失敗（已查證） | 第 8 節接受舊值；`kinds`、`files[path].kind` 兩處同樣相容 |
| A：`build-md.mjs` 漏列（已查證） | 加入第 8、10 節 |
| A：快取鍵、router 快取、`dg.layer` 退回、跨層連結 | 7.1、7.3 |
| A：`detailDone`、`side`、callout tier、機制分頁篩選過多 | 刪除 |
| B：估算漏算「步數 × 每步等待」 | 第 12 節改用步數估算 |
| B：分輪補細部要重讀 `guide.json`、diff 讀兩次 | 改成一輪寫完（第 6 節） |
| B：整份覆寫的輸出累加 | 6.1 局部存檔 |
| B：摺疊後重載 skill 會連帶重讀 | 6.2 用 `check` 接續 |
| B：規模門檻沒有根據 | 先不設，實測後再定（6.3） |
| 使用者：有註解不等於看得懂 | 5.2 規則與正反例、6.4 模擬讀者（選用）、6.5／7.4 讀者回報 |

## 10. 要改的檔案

| 檔案 | 改什麼 |
|---|---|
| `skill/code-mentor/SKILL.md` | 第 5 節加 5.1–5.5；第 3 節流程改成第 6 節；深度表；第 6 節「看不懂時」加 6.5 的處理方式 |
| `skill/code-mentor/references/guide-format.md` | `chain`、`tier`；kind 值改名與舊值相容 |
| `lib/check.mjs` | 第 8 節 |
| `lib/build-md.mjs` | 第 8 節 |
| `lib/selftest.mjs` | 第 8 節每條一個案例；`資料庫` 舊值相容；3.3 的分類規則 |
| `templates/js-app.js` | 下拉選單、篩選、跨層連結、`chain` 顯示、「看不懂」按鈕、`kindOf0` |
| `templates/js-diff.js` | 只改 `fillBlock` 快取鍵 |
| `templates/report.css` | 下拉選單、`chain` 框、「看不懂」按鈕 |
| `README.md` | 四種檢視、「看不懂」按鈕、「驗讀」的說法 |

## 11. 驗證

1. `selftest` 通過。
2. 用 `-3` 這份舊 `guide.json` build：
   - 不失敗；
   - 「依情境」分頁的站、註解、callout 和現在相同；
   - 「依檔案」分頁依新規則重新分組，「資料庫」標題變成「資料模型」（預期差異）；
   - 切到某一層顯示「沒有細部說明」提示。
3. 同一分支用新版從頭產生一次（教學），從 `opencode.db` 量：總時間、步數、Magic Context 摺疊次數、`show` 次數、context 峰值。
4. 檢查內容：
   - 每站 `hunks` 是否依 5.3 排序；第 2 站有沒有 `chain`；
   - `statusOrder`、`sortAccessors`、四個 `useState` 有沒有 detail，且照 5.2 的三題能回答。
5. 四種檢視各截一張圖給使用者看；按一次「看不懂」，確認複製的文字。

通過標準：第 3 步總時間 ≤ 15 分鐘（上限 20 分鐘）、摺疊後沒有重讀已完成的站、第 4 步全部成立。沒達到時，先依量到的數字調整流程，不擴大範圍。

## 12. 時間估算（未實測）

公式：`步數 × 每步等待約 10 s ＋ 輸出 token ÷ 145 ＋ shell 時間`。

| 項目 | 估計 |
|---|---|
| 步數：collect、讀格式、規劃約 4；8 站 × 3（show、寫、存）約 24；logic 約 5；check／修正／build 約 6；開啟與回覆約 3 | 約 42 步 → 約 7 分鐘 |
| 輸出：core + detail + chain + logic 約 35k token | 約 4 分鐘 |
| shell（show、check、build） | 約 1.5 分鐘 |
| **合計** | **約 12–13 分鐘** |
| 開啟「驗讀」（6.4） | 再加約 3–5 分鐘 |

依據：11/19 實測（75 步、21 分 50 秒；每步等待中位數 8 s，cache 未命中 12–13 s；輸出約 145 token/s；build 8.7 s）。修正 Magic Context 門檻與新流程後尚未實測。
