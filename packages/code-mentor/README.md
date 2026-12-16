# code-mentor

把 git 分支或 MR 的修改，或一個模組的完整程式，做成**以情境為主、像 GitLab diff 一樣逐段講解**的 code 導讀。產出一個離線就能開的 HTML，加一份 Markdown。

- 兩種範圍：**Diff**（這次改了什麼）和**模組**（這個模組在做什麼、怎麼做，可以把多個 MR 合起來看）。
- AI 只負責寫講解（`guide.json`）。
- 真正的 diff、畫面渲染、「每個改過的檔案都有被講到」的檢查，都由工具負責。
- 不依賴任何套件，只需要 Node.js 18 以上和 git。

## 能看到什麼

| 分頁 | 內容 |
|---|---|
| 功能總覽 | 不放程式，只說明做了哪些功能、為什麼做、各自的狀態，點進去看對應的站 |
| 主線 | 一個操作從畫面到資料庫的完整路線，附流程簡圖 |
| 資料表 | 這個功能讀寫哪些資料表、每個欄位的型別、意義、**來源**（哪個畫面欄位寫入）、狀態值對照，附關聯圖。不論這次有沒有改到都會列，給資料轉移、回答欄位問題用。最下方是「這次結構變更」：從 EF Core migration 推出的這次表與欄位變更（ER 圖） |
| 邏輯與機制 | 先列機制（流程圖、狀態圖與相關程式），再列邏輯導讀：一個問題、依執行順序的幾步，左邊說明、右邊只框那段程式 |
| 依情境 | 照使用者操作的順序一站一站講：情境、為了完成什麼、我做了什麼，下面接該站的程式碼和逐行註解 |
| 依檔案 | 所有檔案，附 +/− 比例條（模組模式改成行數），標出產生檔和大檔案，連回它屬於哪一站或機制 |

分頁照「規則 → 資料流 → 邏輯 → 程式」排。沒有內容的分頁不顯示；依情境、依檔案一定有。分頁列右邊的標籤顯示這份報告的 `範圍:深度`，例如 `Diff:導讀`、`模組:教學`。範圍由工具記錄，不由 AI 填。

程式碼區的功能：
- 同一站裡同一個檔案只出現一張卡片，裡面依序列出這站講到的區塊（「區塊 2／6」加行號範圍）。每個區塊可以單獨收合。
- 模組模式沒有 +/−，整個檔案照段落切成區塊；長檔案超過 120 行才切。
- 語法上色、行內字詞差異。
- 上下文一次展開 20 行，也能一次收回 20 行，或整段收合。
- 「全部收合／全部展開」一次處理所有檔案區塊。全部展開前一定會先問你，並告訴你會打開幾個檔案、幾行變更。
- 單欄和並排可以全部一起切，也可以單獨切某一塊。
- 第一個分頁「**功能總覽**」不放程式，只說明這個分支做了哪些功能、為什麼做、各自的狀態，每個功能可以點進去看對應的站。產生報告時，AI 會先寫好這一頁請你確認功能有沒有缺，確認後才寫 code 講解（說「不用確認」就直接寫完）。這一步只問一次：你的下一則訊息沒有反對功能清單，AI 就接著寫完。這時的報告頂端會標「草稿：N 站還沒寫」，`導讀`／`教學` 有站沒寫時無法正式 build。
- 分頁列最左邊的下拉選單切換四種檢視：**整體**（全部檔案、核心說明）、**前端**、**後端**、**資料模型**（只看那一部分，加上細部說明，例如每個畫面狀態控制什麼、排序表決定什麼）。舊報告沒有細部說明，切到某一層時只會篩檔案。
- 每站跨多個檔案時，「我做了」下方有一段**呼叫鏈**，先看整條路再看程式。
- 每則說明右上角有「看不懂」：按下會複製三行：報告資料夾、「第 N 站… 檔案路徑 L行號」、說明開頭，貼回任何對話（新的 session 也可以），AI 只重寫那一則。想在產生時就多一道檢查，說「驗讀」（另派一個 agent 扮演不熟專案的讀者檢查每則說明，約多 3–5 分鐘）。
- 側欄左下角的「顯示設定」集中所有全域開關：並排、完整檔案、隱藏格式化差異、精簡工具列（底部工具列只顯示符號）、文字填滿寬度、介面與程式字體大小、快捷鍵一般／vim。「收合所有檔案／展開所有檔案」固定在側欄左下角。側欄收合與深淺色切換在左上角。
- 側欄檔名完整顯示（過長就換行）；同名檔案自動補上足以區分的上層資料夾。
- 「隱藏格式化差異」開啟後，只改了換行、縮排、空白、單雙引號或結尾逗號的行不顯示；整段 hunk 或整個檔案都是格式化時，整段或整個區塊一起隱藏。有註解的地方不隱藏，「看完整檔案」也照常顯示全部。只在有這類差異時才出現這個勾選。
- 所有 diff 寬度統一，拖曳右緣可一起調整，雙擊還原；並排時中間的分隔線也能拖。
- 註解直接掛在那一行下面，支援範圍註解（`L47–L62`）、步驟編號、跨檔案跳轉。
- 註解分種類：改了什麼、怎麼改、為什麼、語法／用法，另有做得好、風險、錯誤。
- Migration 這類產生檔一定附白話語法說明，還有「Entity 設定 ↔ migration 語法」的對照。

### 鍵盤操作

整份報告可以只用鍵盤讀。按 `?` 隨時列出目前的快捷鍵。快捷鍵有兩套，在「顯示設定」切換，選擇會記住：

| 動作 | 一般版（預設） | vim 版 |
|---|---|---|
| 上下捲一小段 | `↓` / `↑` | `j` / `k` |
| 翻頁 | `PageDown` / `PageUp` | `Shift+j` / `Shift+k`（也可用 `f` / `b`） |
| 程式碼往左／右（長行） | `←` / `→`，加 Shift 一次一欄寬 | `h` / `l`，加 Shift 一次一欄寬 |

兩套共用的按鍵：

| 按鍵 | 動作 |
|---|---|
| `n` / `Shift+n` | 下一個／上一個檔案卡片（全部收合時也能精準定位） |
| `]` / `[` | 下一個／上一個區塊 |
| `x` | 收合／展開目前區塊 |
| `o` | 收合／展開目前檔案 |
| `p` | 在右側側窗看整個檔案 |
| `s`、`a`、`w` | 並排／單欄、完整檔案、自動換行 |
| `u`／`d`／`c`（加 Shift 一次全部） | 往上展開 20 行、往下展開 20 行、收回 |
| `-`、`=`、`0` | 程式字體縮小、放大、還原 |
| `t` | 收合底部工具列 |
| `Esc` | 關閉說明、側窗或面板 |

「目前」指的是被框起來的那張卡片或那個區塊：用 `n`、`]` 跳過去的，或畫面中間那一個。

## 第一次安裝

前提：已安裝 [Node.js](https://nodejs.org/) 18 以上和 git。

每台機器裝一次就好，所有專案共用，不必每個專案重裝。

```bash
npm i -g @edemilorhea/code-mentor
```

接著選擇要裝到哪些 AI 工具（支援 OpenCode、Claude Code、Codex）：

```bash
code-mentor setup                          # 列出三個工具讓你輸入編號；直接 Enter = 本機偵測到的工具
code-mentor setup --target claude,codex    # 不詢問，直接指定
code-mentor setup --all                    # 三個都裝
```

偵測方式：家目錄有 `.config/opencode`、`.claude`、`.codex` 就算有裝。裝完記得**重開 AI 工具**，它才會讀到新的 skill。

| 工具 | 裝了什麼 | 怎麼叫出來 |
|---|---|---|
| OpenCode | skill `~/.agents/skills/code-mentor`、agent `~/.config/opencode/agent/code-mentor.md` | `/code-mentor`（需加 plugin，見下方），或 Tab 切到 `code-mentor` agent |
| Claude Code | skill `~/.claude/skills/code-mentor` | `/code-mentor` |
| Codex | skill `~/.agents/skills/code-mentor`（和 OpenCode 共用同一份） | `$code-mentor`，或 `/skills` 選 |

Claude Code 和 Codex 沒有 `code_mentor` 工具，skill 會改用 `code-mentor` CLI，所以 CLI 要先全域安裝。

之後 `npm i -g` 升級時，只會更新已經裝過的那幾份；第一次安裝不會寫任何檔案，只提示執行 `setup`。自動更新沒跑時（例如 npm 設了 `ignore-scripts=true`），手動再跑一次 `code-mentor setup`。不想自動更新家目錄的檔案，安裝前設環境變數 `CODE_MENTOR_SKIP_SETUP=1`。

確認裝到新版：`code-mentor help` 的用法裡要有 `setup [--target`。

| 裝了什麼 | 位置 | 範圍 |
|---|---|---|
| CLI | 全域 node_modules | 這台機器所有專案 |
| skill／agent | 見上表 | 這台機器所有專案 |
| 產出 | 每個 repo 的 `.code-mentor/output/docs/<來源>-<hash>/` | 只有那個 repo，自動被 git 忽略 |

`setup --project` 改裝到目前專案：`.agents/skills/`、`.claude/skills/`、`.opencode/agent/`。只在該專案生效，而且會蓋過全域那份；升級時要在該專案重跑一次。

其他安裝方式：

```bash
# 不想安裝，每次直接跑（第一次會先下載）
npx -y @edemilorhea/code-mentor help

# 直接從 GitHub 安裝最新版
npm i -g github:Edemilorhea/code-mentor

# 只給目前這個專案用的 skill（裝到 ./.agents/skills/code-mentor）
code-mentor skill install --project
```

用 Bun 也可以：`bun add -g @edemilorhea/code-mentor`，或 `bunx @edemilorhea/code-mentor help`。

### 當 OpenCode V2 plugin 用

同一個套件也是 OpenCode V2 plugin。在 `opencode.json` 加：

```json
{ "plugins": [{ "package": "@edemilorhea/code-mentor" }] }
```

重開 OpenCode 後會多出：

- `code-mentor` skill（你已用 `skill install` 裝過時，以你裝的為準）。
- `code_mentor` 工具：`collect`、`show`、`check`、`build`。AI 直接呼叫，不必另外裝 CLI。
- `/code-mentor` 指令：例如 `/code-mentor 概覽 MR 123`；`/code-mentor --help` 列出怎麼下 prompt。它會先偵測本機有沒有 `implementation-understanding-tutor`、`change-understanding-review`、`diagram-design`，有的話用它們決定怎麼講，沒有就用內建規則。

想要專門的導讀模式，再裝 primary agent。npm 套件無法自動新增 agent，所以要手動跑一次：

```bash
code-mentor agent install            # 裝到 ~/.config/opencode/agent/code-mentor.md
code-mentor agent install --project  # 裝到 ./.opencode/agent/code-mentor.md
```

重開 OpenCode 後按 Tab 切到 `code-mentor`。這個 agent 只能寫 `.code-mentor/` 底下的檔案（實際寫在 `collect` 回報的工作資料夾），不改程式、不 commit、不 push、不切分支；判斷不出比較基準時會停下來問你，不會自己猜。

不用 OpenCode 的話，照上面的 CLI 加 skill 方式用就好，兩種可以並存。

### 講解內容由誰決定（內容大腦）

code-mentor 只負責 diff 的收集、渲染與覆蓋檢查。「怎麼理解、怎麼講」依本機有哪些 skill 決定：

| 本機有的 skill | 誰當大腦 |
|---|---|
| `implementation-understanding-tutor` | tutor 決定情境、站的順序與逐段講法；有 `change-understanding-review` 時一併用它分組與判斷 Added／Modified／Removed |
| 只有 `change-understanding-review` | review 負責分組與判斷，逐段講法用內建規則 |
| 兩個都沒有 | 內建規則（skill 的 `references/`），講解深度要求不變 |

有 `diagram-design` 時，只在你要架構圖、sequence 圖，或機制用文字講不清楚時才用它畫圖，存在工作資料夾的 `diagrams/`。

兩邊規則衝突時：格式、覆蓋、輸出位置聽 code-mentor；內容怎麼講聽大腦。

| 你要的 | 用哪個 |
|---|---|
| 整個分支／MR／diff，每個檔案都要講到 | code-mentor |
| 一個功能或 method 的故事頁 | `explain-with-code-walkthrough` |
| 單張圖 | `diagram-design`，嵌進上面任一種 |

## 使用教學：從產生到讀懂一份導讀

### 1. 決定要看「Diff」還是「模組」

| 你想知道 | 範圍 | 對 AI 這樣說 |
|---|---|---|
| 這次改了什麼 | Diff | 「用 code-mentor 導讀這個分支」、「導讀 MR !123」 |
| 這個模組在做什麼、怎麼做（不管是哪次改的） | 模組 | 「導讀 `src/pages/orders` 模組」、「完整看一次 `src/pages/orders`」 |
| 功能分好幾個 MR 做完，想一次看完整功能 | 模組 | 「把 MR !12 和 !15 合起來看整個功能」 |

- 不說就是 Diff。只給一個路徑、看不出要哪一種時，AI 會先問你一題。
- 也可以直接寫：`/code-mentor 模組:教學 src/pages/orders`、`/code-mentor diff:概覽`。
- AI 的第一則回覆會寫出它選的 `範圍:深度`。選錯就說「改成模組」或「改成 Diff」。

### 2. 讓 AI 產生

AI 會依序做這些事：收集程式 → 先寫「功能總覽」請你確認有沒有缺 → 一站一站寫講解 → 有讀寫資料庫時整理「資料表」 → 檢查到沒有漏講 → 產生 HTML。最後告訴你報告資料夾的位置。說「不用確認」它就直接寫完。

想邊寫邊看，另開一個終端機跑 `code-mentor serve`（見下方「即時預覽」）。

### 3. 打開報告

在報告資料夾（`.code-mentor/output/docs/<來源>-<hash>/`）直接打開 `index.html`。不需要網路，也不需要啟動任何服務。

### 4. 建議的閱讀順序

1. **功能總覽**：先知道有哪些功能、為什麼做。
2. **主線**：看一個操作從畫面走到資料庫的路線。
3. **依情境**：照操作順序一站一站讀程式。用 `n` 跳檔案、`]` 跳區塊，`x` 收合讀過的區塊。
4. **資料表**：要回答「這個欄位存什麼、從哪來」時看這頁。
5. **依檔案**：想照檔案找某段程式時用。

左上角的下拉選單可以只看前端、後端或資料模型。

### 5. 看不懂就按「看不懂」

每則說明右上角有「看不懂」。按下會複製三行：報告資料夾和 `範圍:深度`、第幾站和完整檔案路徑加行號、說明開頭。貼到任何對話（新的 session 也可以），AI 會找到那份報告，只重寫那一則。

也可以直接說「第 3 站看不懂」，它只重寫那一站。

### 6. 需要更深再加深

先跑概覽最快；看完想深入，說「加深成導讀」或「加深成教學」。AI 在同一份導讀上補內容，已寫的站不重來。

### 7. 分享給別人

給整個報告資料夾最保險（可以壓成 zip）。只要給人看的話，最少要給：

- `index.html`：程式碼和講解都在裡面，直接打開就能看。
- `diagrams/`：只有報告用到細部圖時才有，要和 `index.html` 放在同一層。

要讓對方用自己的 AI 接著改，要再給 `guide.json` 和 `diff.json`。報告裡有原始碼，只傳給可以看這份程式碼的人。

## 最快的用法：叫 AI 做

在要導讀的 repo 裡，對 AI 說：

> 用 code-mentor 導讀這個分支

或：

> 用 code-mentor 導讀 MR !123

或：

> 用 code-mentor 導讀 src/pages/orders 模組

AI 會依序做這些事：收集程式 → 寫講解 → 檢查到沒有漏講 → 產生 HTML，最後告訴你檔案位置。開始寫之前，它會先告訴你這次的範圍與深度。

看不懂某一站時，直接跟它說「第 3 站看不懂」。它只會重寫那一站，不會整份重來。

### 講多深：三個等級

後一級包含前一級。不說就是「導讀」。

| 等級 | 這樣說 | AI 會寫 | 適合 |
|---|---|---|---|
| 概覽 | `/code-mentor 概覽`，或「概覽這個分支」 | 情境、每站做了什麼、每個檔案一句摘要。不寫行註解 | 先知道改了什麼；分支很大 |
| 導讀（預設） | `/code-mentor`，或「導讀這個分支」 | 概覽，加上核心程式逐段行註解 | 一般情況 |
| 教學 | `/code-mentor 教學`，或「用教學等級導讀這個分支」 | 導讀，加上機制圖、「邏輯與機制」分頁的邏輯導讀、語法說明 | 要完全讀懂 |

- 等級可以往上加：先跑概覽，之後說「加深成導讀」或「加深成教學」。AI 在同一份 `guide.json` 上補內容，已寫的站不重來。
- 等級記在 `guide.json` 的 `depth`。`check` 在概覽等級不會警告「這站沒有註解」；教學等級沒有 `logic` 時會警告。
- 最花時間的是 AI 讀程式、寫講解。分支很大時先跑概覽最省時間。

### 忘了怎麼說：`--help`

```text
/code-mentor --help
```

AI 會直接列出怎麼下 prompt：三個等級、怎麼指定範圍、範例，以及「不要報告檔」時該用哪個 skill。它不會開始分析程式。在終端機跑 `code-mentor --help` 也會在指令說明後面印出同一份內容。

### 不是要報告檔的時候

| 你想要 | 這樣說 | 會用到 |
|---|---|---|
| 整個分支／MR 的 HTML 報告 | 「導讀這個分支」 | code-mentor |
| 在對話裡看改了什麼，不產生檔案 | 「這次改了什麼」 | `change-understanding-review` |
| 一站一站被帶著讀 | 「帶我讀這次的 code」 | `implementation-understanding-tutor` |

後兩個是另外的 skill，沒安裝就沒有；code-mentor 不需要它們也能用。

## 比較範圍

| 你要看的 | 指令 |
|---|---|
| 目前分支 vs 建立時的基準分支（預設，含未 commit 的修改） | `code-mentor collect` |
| 只看已 commit 的部分 | `code-mentor collect --no-worktree` |
| 某個 MR／PR | `code-mentor collect --mr 123` |
| MR 在別的 remote，或要指定目標分支 | `code-mentor collect --mr 123 --remote upstream --target release/1.0` |
| 指定另一個 base 分支 | `code-mentor collect --base origin/release` |
| 兩個 ref 之間 | `code-mentor collect --range v1.0..v1.1` |
| 連 `.gitignore` 忽略的檔案也要看 | `code-mentor collect --include-ignored` |
| 一個或多個模組的完整程式（模組模式） | `code-mentor collect --module src/pages/orders,src/api/orders` |
| 模組在某個版本的樣子 | `code-mentor collect --module src/pages/orders --at v1.2` |
| 多個 MR 碰過的檔案，合起來看完整程式 | `code-mentor collect --module-mr 12,15` |

模組模式讀的是檔案的完整內容，不是 diff：沒有 +/−，報告標成「模組」。`--module` 和 `--module-mr` 可以並用，檔案取聯集；兩者都不能和 `--mr`、`--range`、`--base` 並用。

符合 `.gitignore` 的檔案預設不進導讀，就算它已經被 git 追蹤。`collect` 會印出排除了哪些，報告標頭也會顯示數量。

分支模式會從本機 reflog 讀取目前分支建立時的基準，避免把預設分支（例如 `main`）誤當成實際基準。`--base <ref>` 可明確覆寫。若 reflog 證據不存在、已過期或有歧義，工具會停止並要求指定 `--base`，不會猜測。

MR 模式會用 `git fetch` 抓 GitLab 的 `merge-requests/<iid>/head`，抓不到再試 GitHub 的 `pull/<iid>/head`。有裝 [`glab`](https://gitlab.com/gitlab-org/cli) 或 [`gh`](https://cli.github.com/) 時，會順便讀 MR 的標題、描述和目標分支。

## 手動流程

所有檔案都放在目標 repo 的 `.code-mentor/output/docs/<來源>-<hash>/`（`.code-mentor/` 會自動被 git 忽略）。每個分支／MR／range 一個資料夾，例如：

```text
.code-mentor/
  current                          # 最近一次 collect 用的資料夾名稱
  output/docs/
    feature-login-3f2a9c/          # 分支 feature/login
    feature-login-3f2a9c-2/        # 同分支用 --new 另開的副本
    mr-123-8b1e04/                 # MR !123
```

- 同一個來源再跑 `collect`：沿用那個資料夾，`diff.json` 更新、`guide.json` 沿用，`build` 覆蓋報告。這樣 `serve` 一直看同一個位置。
- 要保留舊的、另開一份：`collect --new`，會建 `-2`、`-3`。
- `show`／`check`／`build`／`serve` 預設用最近一次 `collect` 的資料夾，`--dir <資料夾>` 可指定。
- 舊版的 `.code-mentor/guide.json`、`.code-mentor/out/` 不再使用，不會被搬移或刪除。

```bash
code-mentor collect          # 1. 產生 diff.json 和 guide.json 骨架，印出工作資料夾和檔案表
code-mentor show f3#2        # 2. 看某個 hunk（f3 = 第 3 個檔案，#2 = 第 2 段）
                             # 3. 編輯工作資料夾裡的 guide.json
code-mentor check            # 4. 檢查漏講、錯誤參照，修到 0 個錯誤
code-mentor build            # 5. 在工作資料夾產生 index.html 和 guide.md
```

### 即時預覽（serve）

用 skill 製作導讀時，第 3.5 步仍開草稿 HTML。中途不自動開頁面。第 8 步正式建置成功後，skill 會用目前的 CLI 開啟本機報告網址，並附上離線檔路徑。若服務啟動失敗，就改開 `index.html`。離線檔可直接閱讀，但沒有即時更新和頁內問答。

想邊寫邊看，也可以自己在終端機啟動：

```bash
code-mentor serve
code-mentor serve --dir ".code-mentor/output/docs/<資料夾>" --cli opencode --idle 1800
code-mentor serve --port 5000
code-mentor serve --answer off
```

- 開啟終端機印出的網址。`serve` 只聽 `127.0.0.1`，預設從 4173 往後找可用的連接埠；指定 `--port` 則不換。每個服務固定監看 `--dir` 指定的報告，省略時採用啟動當下最近一次 `collect` 的資料夾。重用前要確認 `GET /api/qa` 回傳的 `workDir` 是同一份報告的絕對路徑，不能只看連接埠。
- `guide.json` 或 `stations/` 站檔存檔後，預覽會用 `--draft --force` 重建，重新整理後保留閱讀位置。檢查結果印在終端機；格式錯誤時頁面顯示紅色錯誤列，保留上次成功的版本。正式交付仍須通過 `check` 並執行正式 `build`。
- 手動啟動可按 Ctrl+C 停止。skill 會帶 `--idle 1800`：連續 30 分鐘沒有頁面維持即時更新連線（SSE）才自動結束。開著頁面不操作不算離線。

#### 頁內問答

每站、每個檔案、每則說明各有獨立的對話（session）。在同一位置可接著追問、查看進度，失敗時可重試。看到引用警示時，請對照原始碼確認答案。頁面開關 `dg.qa` 只隱藏問答介面，不會停止服務或關閉自動答題。

`serve` 預設收到問題才呼叫 AI，不需要主對話執行 `qa wait`。手動啟動預設用 `--cli auto`，依序找 `opencode`、`claude`、`codex`，也可用 `--cli` 指定其中一個。OpenCode 需要新的 `code-mentor-qa` agent；缺少時請執行 `code-mentor setup --target opencode`，再重開 OpenCode。

**提問前請確認資料可傳給模型服務。** 答題只讀，不會修改程式碼或報告，但問題及相關程式碼片段可能傳給模型服務並產生費用。若不想自動呼叫模型，請手動用 `--answer off` 啟動；只有在這個模式下明確要求人工接手，才使用 `qa wait`／`qa answer`。

`check` 遇到下面這些情況會報錯：
- 有改過的檔案或 hunk 沒被任何一站講到。要略過的話，必須在 `files` 寫明原因。
- 產生檔或大修改沒寫摘要。
- 產生檔沒寫白話的語法說明。
- 註解指到的行號不在那段 diff 裡。

- 資料表引用的 ModelSnapshot 或依據檔案不存在，或列了 snapshot 裡沒有的欄位。

`check` 另外會警告（不擋 build）：某一站有程式變更卻沒有任何註解、一站塞了超過 8 個區塊、一個主站超過 4 個子站、站講到的區塊沒有註解（導讀和教學等級），或用到的欄位沒寫意義與來源。

## guide.json 範例

```json
{
  "title": "新增帳號申請",
  "summary": "使用者可以線上申請帳號，送出後拿到臨時密碼。",
  "intent": "Confirmed",
  "scenarios": [{
    "id": "apply", "title": "申請帳號",
    "stations": [{
      "id": "s1", "title": "送出申請",
      "situation": "使用者填完表單按送出",
      "purpose": "建立待審核的帳號",
      "did": "新增 ApplyAccount API 和 Users 表",
      "change": "ADDED", "status": "unverified",
      "hunks": ["f1", "f2#1"],
      "notes": [{ "hunk": "f2#1", "line": 12, "kind": "why", "text": "先檢查重複，避免同一人申請兩次" }]
    }]
  }],
  "files": {
    "Migrations/20260101_AddUsers.cs": {
      "summary": "建立 Users 表",
      "explain": "`Up` 是套用時要做的事，`Down` 是還原。`table.Column<int>` 定義欄位型別。"
    }
  }
}
```

選填的 `logic` 會顯示在報告的「邏輯與機制」分頁（排在機制後面）：一個問題、依執行順序的幾步，每步左邊是說明，右邊是只框那段程式的面板，捲到哪一步就換哪段。

```json
"logic": [{
  "id": "l1", "station": "s1",
  "question": "送出申請時，系統怎麼產生並保存臨時密碼？",
  "input": "已通過前端檢核的表單",
  "steps": [{ "title": "後端再檢核一次", "text": "前端檢核可以被繞過。", "hunk": "f2#1", "line": 12, "to": 18 }],
  "result": "寫入 Draft 申請，回傳臨時密碼一次。",
  "handoff": "前端導到上傳頁。",
  "failure": "名稱重複回 400。"
}]
```

流程見 [`skill/code-mentor/SKILL.md`](skill/code-mentor/SKILL.md)。欄位與寫作規則依步驟分在 [`skill/code-mentor/references/`](skill/code-mentor/references/)：`plan.md`（站與骨架）、`writing.md`（預設讀者與寫法）、`roles.md`（檔案角色標籤怎麼猜）、`station.md`（行註解與呼叫鏈）、`spine.md`（主線、閱讀順序、機制與圖）、`logic.md`（邏輯導讀）、`migration.md`（產生檔）、`update.md`（更新、加深、看不懂）。

## 常見問題

**無法確認分支建立基準／reflog 證據不明確**：用 `--base <ref>` 指定。Git reflog 可能因過期或清理而缺少建立紀錄。**目前就在建立基準分支上**：請用 `--base <ref>` 指定比較基準，或用 `--mr` 看某個 MR。

**MR 抓不到**：你的 GitLab 可能沒開放 MR ref。改用 `--range origin/<目標分支>..origin/<MR 分支>`。

**HTML 很大**：大檔和產生檔預設收合，點開才渲染。

**`@latest` 裝到舊版**：npm 的版本清單會快取最多 5 分鐘（registry 回傳 `Cache-Control: max-age=300`）。剛發布時可指定版本 `npm i -g @edemilorhea/code-mentor@<版本>`，或加 `--prefer-online`。

**裝了新版，`code-mentor help` 還是舊的**：PATH 上可能有別處的舊版（例如 Bun 或其他 Node 版本）。用 `npm ls -g @edemilorhea/code-mentor` 看 npm 裝的版本，`Get-Command code-mentor -All`（PowerShell）或 `which -a code-mentor` 看實際執行的是哪一個。

**看不到 code-mentor skill／agent**：先重開 AI 工具；還是沒有就跑 `code-mentor setup` 並選那個工具，再重開。

## 更新與移除

```bash
# 更新（每台機器一次；已裝過的 skill 和 agent 會自動一起更新）
npm i -g @edemilorhea/code-mentor@latest

npm rm -g @edemilorhea/code-mentor   # 移除工具
# skill、agent 要手動刪掉：~/.agents/skills/code-mentor、~/.claude/skills/code-mentor、~/.config/opencode/agent/code-mentor.md
```

## 規劃中

- **書架模式**：`code-mentor serve` 開一個首頁，列出所有專案的導讀，可搜尋、切換書庫來源（專案資料夾、單檔、之後的 SQLite）。
- **只給一個 `index.html` 就能完整分享**：細部圖內嵌，並能從 `index.html` 還原出報告資料夾。
- 排除已 commit 但不想導讀的路徑（例如文件、產出檔），不必寫進 `.gitignore`。

## 開發

```bash
node lib/sbs.mjs --selftest   # 並排配對與註解放置的自我檢查
node lib/selftest.mjs         # check 與 logic（邏輯導讀）驗證、HTML／Markdown 輸出的自我檢查
npm i -g .                    # 從原始碼安裝
```

結構：`lib/run.mjs` 是四個指令的主體，CLI（`bin/`）和 OpenCode plugin（`plugin/index.mjs`）共用。報告整頁由 `templates/js-*.js` 在瀏覽器渲染，樣式在 `templates/css-*.css`；兩者都依頁面區域分檔，`lib/build-html.mjs` 的 `JS_PARTS`、`CSS_PARTS` 決定接合順序。要顯示哪些分頁由 `tabsHtml` 決定；快捷鍵定義在 `templates/js-toolbar.js` 的 `KEYMAP`；`lib/efsnapshot.mjs` 解析 EF ModelSnapshot 給資料表分頁用；`lib/serve.mjs` 是即時預覽。本機測 plugin 可在 `opencode.json` 用 `{ "package": "<repo 絕對路徑>" }` 載入。

## License

MIT
