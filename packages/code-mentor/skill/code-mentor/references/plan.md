# 規劃：站的結構、覆蓋與欄位

流程第 2 步讀一次，之後不要重讀。每個深度等級都適用。句子怎麼寫在 `writing.md`，和這一份一起讀。

## guide.json 的骨架

```json
{
  "title": "標題", "summary": "一句結論", "need": "需求",
  "depth": "概覽|導讀|教學",
  "outOfScope": ["..."], "unknowns": ["..."], "evidence": "用了哪些證據、跑過什麼",
  "rules": [{ "id": "R1", "rule": "一張自然人憑證對一個登入帳號", "why": "沒有這條，同一個人換一家事業就多一個帳號，停權停不乾淨", "data": ["SCUser.CardNo"], "example": "王小明用卡號 A123 登入", "not": "一家事業授權這個人，是另一件事（R2）", "status": "verified|inferred" }],
  "schemaChanges": [{ "db": "申報 / Base", "table": "AccountApplicationReview", "change": "新表 AccountApplicationReview", "why": "...", "ifMissing": "沒套用時會壞什麼", "how": "migration 20261204100133 或 seed：--portal authority", "station": "s13" }],
  "features": [{ "title": "申請帳號", "what": "申請人填表送出，拿到臨時密碼", "why": "醫院不用再人工開帳號", "status": "done|unverified|gap", "stations": ["s3"] }],
  "scenarios": [{
    "id": "apply", "title": "大同醫院申請帳號", "actor": "申請人",
    "stations": [{
      "id": "s3", "title": "送出申請，拿到臨時密碼", "parent": null,
      "situation": "情境：使用者這時在做什麼",
      "purpose": "為了完成：要解決什麼",
      "did": "我做了：改了哪裡",
      "change": "ADDED|MODIFIED|REMOVED", "status": "done|unverified|gap",
      "hunks": ["f12", "f13#2", "src/x.ts"],
      "callouts": [{ "kind": "what|how|why|syntax|good|risk|bug", "title": "...", "text": "markdown-lite" }]
    }]
  }],
  "kinds": { "後端": ["src/server/**", "apps/api/**"], "前端": ["ClientApp/**"], "資料模型": ["src/**/Migrations/**"] },
  "files": {
    "path/to/file": {
      "kind": "前端|後端|資料模型|其他",
      "role": "測試|產生檔|前端頁面|前端元件|前端 Model|前端 Service|API 入口|跨模組契約|規則|Handler|後端 Command／Query|API DTO|Entity|後端 Service|DB 設定|設定／資料|其他",
      "summary": "", "purpose": "這個檔案是什麼、為了什麼存在（寫法在 station.md）", "skip": "略過原因", "skipHunks": ["f3#4"]
    }
  }
}
```

其他欄位在用到它的那一份：站的 `intuition`／`chain`／`notes` 在 `station.md`；`spines`／`readingOrders`／`mechanisms` 在 `spine.md`；`logic` 在 `logic.md`；`files[path].explain`／`mapping` 在 `migration.md`。

欄位說明：

- `summary`：頁首的導言，只寫**一句結論**：這個分支讓誰能做什麼，必要時用分號帶一個附帶修正。
  - 不列點、不換行，畫面只顯示成一行（`inl()`）。
  - 細節放在 `features`，範圍說明（例如「某段程式在別的分支」）放在 `outOfScope`，不塞進導言。
  - 好：「許可自然人改用 GSP 的 CerKeyStr 當序號，所以實體卡和 App 登入會進到同一個帳號；另外修正 Local 模式的上傳路徑。」
  - 不好：「這個分支做了三件事。第一……第二……第三……另外……」
- `depth`：這份導讀的深度等級（`SKILL.md`「深度等級」）。只能是 `概覽`、`導讀`、`教學`；不填時 `check` 照 `導讀` 的規則檢查。
- `rules`：業務規則來源資料，不另開規則清單。以 `features[].rules` 明確連結，規則錨點供主線／資料表連結；舊 guide 缺此欄時，渲染器從該功能主線的 steps.rule 推斷。只有沒有新功能文字的舊卡，才把推斷或明確連結的規則句子以精簡「需求」列呈現；找不到規則內容時顯示 id，絕不把未匹配規則任意塞到某張卡。`導讀`／`教學` 要有證據才寫規則；純開發支援功能可不填，不要編造業務規則。讀者靠它把「規則 → 資料 → 操作 → 程式」串起來：為什麼資料分成這幾張表、某個欄位存來做什麼、為什麼需要這個 API。每條一項：
  - `id`：`R1`、`R2`…，主線步驟與資料表欄位用它連回來。
  - `rule`：用業務的話寫一句，不寫類別或方法名。
  - `why`：為什麼要有這條規則。要能回答「如果沒有這條規則，會出什麼錯」。
  - `data`：負責記住這件事的欄位，`Table.Column`（例 `CompanySCUser.Status`），一個字串或字串陣列。指到的表與欄位一定要列在 `tables`，否則 `check` 報錯。
  - `example`（選填）：沿用主線 `exampleCase` 的人物與資料。
  - `not`（選填，盡量寫）：它不是什麼，擋掉讀者最容易混淆的理解。例：「HMAC 不是憑證登入的驗證步驟」。
  - `status`（選填）：讀到證據寫 `verified`；推測寫 `inferred`，或讓 `rule` 以「推測：」開頭。
  - 規則來源依序：SA／規格文件、專案的 `CONTEXT.md`、程式裡的檢查邏輯（驗證、唯一鍵、狀態判斷）。沒有證據的寫「推測：」。
  - 例：「系統要比對不同帳號是不是同一個身分證字號，又不能把明碼傳給帳號模組 → 傳 HMAC」；`not`：「HMAC 不是憑證登入的驗證步驟」。
  - 同一個「為什麼」完整寫一次，寫在規則。站的 callout 和行註解用一句話帶過原因、再附「（見規則 Rn）」，然後寫這段程式自己才有的細節（`station.md`）。不要只寫「見規則 Rn」，讀者不該為了一句原因跳頁。
  - `check`：id 重複或缺 id／`rule`、主線步驟或欄位的 `rule` 指到不存在的規則、`data` 找不到表或欄位時報錯；規則缺 `why` 時警告。不強制每個功能都有業務規則。
- `schemaChanges`：資料庫改動，有 schema 改動時三種深度都要寫，顯示在「功能總覽」的業務規則之後。寫法在 `migration.md`「資料庫改動站」。
- `features`：「功能總覽」分頁（報告第一個分頁，不放程式）。每個功能一項：`title` 功能名稱、`requirement` 實際需求、`constraint` 設計約束、`support` 開發配套（先寫這三者，再寫 `what`／`why`／code links）、`what` 使用者能做什麼、`why` 為什麼要做、`status` 同站的狀態、`stations` 講這個功能的站 id、`rules` 關聯的業務規則 id、`source` 來源文件與章節（最後顯示）。`requirement`／`constraint`／`support`／`source` 都是選填字串；只寫有證據的內容，不猜來源。保留既有三列卡片與標題號碼、名稱、狀態。列主站即可，子站會自動涵蓋（指向子站也算涵蓋它的主站）。主線用 `spines`（陣列），寫法在 `spine.md`。分頁也顯示 `summary`、`need`、`outOfScope`、`unknowns`。`導讀`／`教學` 沒有 `features` 時 `check` 警告；主站沒被任何功能引用時也警告。
- `hunks`：可填檔案 id（整檔）、路徑，或 hunk id（`f13#2`）。
- `parent`：設為某主站 id 時，這站是子站，顯示成 `3-a`、`3-b`。
- 文字欄位支援 markdown-lite：`` `code` ``、`**粗體**`、空行分段、`- ` 清單、`[文字](diagrams/…)` 連結（開新分頁）。工具會跳脫 HTML。連結只接受 `diagrams/` 開頭的相對路徑，其他寫法（`http:`、`../`、絕對路徑）照原文顯示；連到的檔案不存在時 `check` 報錯。
- 報告上方的下拉選單有四種檢視：整體（全部檔案、只顯示 core）、前端、後端、資料模型（只顯示那一類檔案，core 加 detail）。資料模型檔另依副檔名歸邊：`ts`／`tsx`／`js`／`vue` 也出現在「前端」，其他也出現在「後端」。
- 「依檔案」分頁把檔案分成 前端／後端／資料模型／其他（舊名 `資料庫` 仍可用，等於 `資料模型`）。工具認得的資料模型：`*.model.ts`／`*.schema.ts`／`*.types.ts`、`model(s)/`／`dto(s)/`／`entity`／`entities/` 目錄、`*Dto.cs`／`*Views.cs`／`*Entity.cs`、`*Dto.java`／`*Entity.java`（Kotlin、Scala 同）、`models.py`／`schemas.py`／`*_model.go`、`Configurations/*Configuration.cs`、migration（`migrations/`、Rails `db/migrate/`、`db/schema.rb`、Alembic `alembic/versions/`）／ModelSnapshot／DbContext／SQL／Prisma。伺服器端樣板（`.cshtml`、`.razor`、`.blade.php`、`.erb`、`.ejs`、`.hbs`、`.pug`、`.twig`、`.jsp`）歸前端；Java、Kotlin、Go、Python、PHP、Ruby、Rust、Elixir、C/C++ 歸後端。其他命名的 Entity、enum、interface 要用 `kinds` 或 `files[path].kind` 指定。優先順序：`files[path].kind` > `kinds`（glob，`**` 跨目錄、`*` 單層）> 工具依副檔名與路徑猜。工具只看副檔名，分不出 Node／monorepo 的 `.js`／`.ts`。專案的 `.js`／`.ts` 同時有前後端時（看 `package.json` 依賴：`express`、`@nestjs/*`、`fastify` 是後端，`react`、`vue`、`@angular/*` 是前端；也看目錄結構），**必須**填 `kinds`。少數例外檔再用 `files[path].kind`。
- `files[path].role`（選填）：檔案標題前的彩色標籤，共 16 類加「其他」（見上方範例）。工具依路徑猜，由上往下取第一個符合的；各語言的路徑怎麼猜列在 `roles.md`，要確認某個檔案會被猜成什麼時才讀。猜錯時才填。舊名 `後端 Model` 仍可用，顯示成 API DTO。讀者可在「顯示設定」選哪幾類預設收合（預設：測試、產生檔），點標籤可一次收合或展開同類檔案。
  - Rust 和 C／C++ 常不分前後端，例如 CLI、函式庫、遊戲、韌體。工具把它們都歸「後端」；整個專案只有一種語言時，前端／後端／資料模型的檢視沒有意義，`kinds` 改用模組分類（例：`{ "後端": ["src/net/**"], "其他": ["src/ui/**"] }`）或乾脆不填，讀者只看「整體」。
  - 前端語言（`.ts`／`.js`）寫的後端（Node、NestJS）：`*.controller.ts` 會猜成 API 入口，但 `*.service.ts`、`*.dto.ts` 會被猜成前端 Service、前端 Model，要手動改成後端 Service、API DTO。

### 最小範例

```json
{
  "title": "新增帳號申請",
  "summary": "申請人送出表單後，系統建立帳號並回傳臨時密碼。",
  "scenarios": [{
    "id": "apply", "title": "申請帳號", "actor": "申請人",
    "stations": [{
      "id": "s1", "title": "送出申請", "parent": null,
      "situation": "申請人填完表單，按下送出。",
      "purpose": "系統要建立帳號，並讓申請人能登入。",
      "did": "新增 `ApplyHandler`，建立帳號並產生臨時密碼。",
      "change": "ADDED", "status": "unverified",
      "hunks": ["f1"],
      "notes": [{ "hunk": "f1#1", "line": 12, "kind": "why", "text": "密碼只在這裡出現一次，所以要立刻回傳。" }]
    }]
  }],
  "files": { "package-lock.json": { "skip": "只是鎖定檔更新" } }
}
```

## 結構

- 一個情境 = **一件使用者看得見的事**，最多 7 個「使用者動作」主站。
- 動作背後的機制、規則放成子站（設 `parent`），不要升成主站。
- 主站 = 一個使用者動作，一個情境最多 7 個。主站可以沒有自己的區塊，只用情境句和 `chain` 帶出子站。
- 子站 = 讀者在這個動作裡會問的一個問題（例：「資料怎麼組出來？」「狀態怎麼擋？」）。一個主站最多 4 個子站（`check` 超過時警告）。
- 子站大小：2～3 分鐘讀得完，約 3～8 個區塊（`check` 超過 8 個時警告，**超過 12 個是錯誤**，不拆不能 build）。一站只有一則說明的篇幅，區塊太多只能把說明壓成一串類別名稱，讀者看不懂。**規劃時就把站拆好**，寫完內容才拆要重寫。必須一起看才懂的程式放同一站，例如前端送出和後端收到同一份資料。
- 不要一個元件或一個檔案就一站。只有 1～2 個區塊、又不回答獨立問題的子站，併回主站或相鄰子站。
- 按鈕到資料表的整條流程由主線（`spines`）負責串，站只放大其中一段。
- 核心檔用 hunk id（`f13#2`）引用，讓每個區塊只顯示一段程式和它的註解。整檔引用（`f13`）只給接線、設定、產生檔。
- 每站的「情境／為了完成／我做了」三句要寫成**情境句**，不要寫技術術語。其他欄位（規則、callout、註解）也照 `writing.md`。讀者卡住時最常問「你為了什麼而做」，`purpose` 就是回答它的地方。
- 站與站之間依**資料流**排序，不要依檔案或分層排序。
- 文字裡提到別的站（`chain`、callout、註解），寫站 id 即可（例：「見 s1a」），但要先用一句話講那一站做了什麼（`writing.md`「少用代號」）。報告會把它換成讀者看得到的編號連結「站 1-a」。不要自己寫編號，編號會隨站的增減改變。
- 功能、情境、站依「確認需求」排：先排主要任務的成功路徑，再排分支和失敗結果；共用零件在第一個用到它的流程裡講解。有 2 條以上主線時另外寫兩種閱讀順序，那是流程第 4.55 步的事（`spine.md`「閱讀順序」），規劃時不用寫。
- **站內順序**：一站的 `hunks` 依閱讀順序排：先資料形狀（model、DTO、Entity、資料表），再入口（畫面元件、Controller），再順著呼叫鏈往下（service → Query／Handler → Policy）。前後端都有的站，前端在前、後端在後。讀者要先知道資料長什麼樣，才看得懂誰在處理它。
- 接線（DI 註冊、migration、seed、路由）放在**資料第一次需要它的那一站**。
- 多個情境時，各用 2–3 行情境線說清楚。
- 尚未實作的流程段落標 `gap`。
- `status: "done"` 只在有測試證據時使用。沒有證據就不要說測試跑過；寫在 `evidence`。
- `need` 寫出需求從哪來（例：「依 MR !12 說明：…」）；從程式推出來的開頭寫「推測：」。
- `change`（ADDED／MODIFIED／REMOVED）依**語意角色**判斷，不是依 git 狀態。

## 覆蓋

- 每個變更檔都要被涵蓋。這是 `check` 強制的；即使只改接線或文件，也要交代它在這次修改中的作用。
- 不要把所有東西倒進同一站，要拆到對應的站。大型分支可用簡短的檔案摘要涵蓋次要變更，但核心行為要在情境站深入解釋。
- `files[path].skip` 只給真正的雜訊（格式調整、lockfile），並寫原因。不要用 skip 隱藏還不懂的變更。
- 大修改與產生檔必須有 `files[path].summary`。

## Callout 種類

Callout 是整站層級的說明，不貼在某一行上。`what`／`how`／`syntax` 也可以用在 callout，例如用一則 `what` 說明這站改之前與改之後的流程差異。

- `why`（藍）：設計原因。
- `good`（綠）：做得好的地方。
- `risk`（琥珀）：風險或要留意的邊界。
- `bug`（紅）：確定的錯誤。
