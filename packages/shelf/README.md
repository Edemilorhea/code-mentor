# code-mentor-shelf

[code-mentor](../code-mentor/README.md) 報告的本機閱讀服務：

- **一台服務開所有報告。** 整台電腦只有一個服務，在哪個專案、哪個 AI 工作階段打開報告，都用同一台。
- **在頁面上直接問 AI。** 每一站、每個檔案、每則說明旁邊都有「問答」按鈕，回答顯示在頁面上的對話視窗，不會混進你和 AI 的主對話。

報告本身由 `code-mentor` 產出。只想要報告的人不需要這個套件。

## 安裝

```bash
npm i -g @edemilorhea/code-mentor-shelf
code-mentor-shelf setup        # 只有 OpenCode 需要：安裝唯讀問答 agent code-mentor-qa
```

## 使用

```bash
code-mentor-shelf start                                         # 只啟動服務（背景執行），印出書架首頁網址
code-mentor-shelf open ".code-mentor/output/docs/<報告資料夾>"   # 開一份報告（省略資料夾 = 目前專案最近一次 collect 的那份）
code-mentor-shelf status                                        # 服務在不在、網址、開著哪些報告
code-mentor-shelf stop                                          # 關閉服務
```

- `start` 和 `open` 都先找執行中的服務，有就直接用，沒有才啟動。服務只聽 `127.0.0.1`。
- 網址是 `http://127.0.0.1:<port>/r/<報告 id>/`。

## 書架

首頁 `http://127.0.0.1:<port>/` 列出所有找得到的報告，左邊依專案分類，上方可以搜尋標題、專案、分支、資料夾。

- **加入資料夾**：在首頁貼上路徑（例如 `E:/Project/Worktree`）按「加入」。書架往下找 2 層（每個資料夾可改 0～4 層），找出有 `.code-mentor/output/docs/` 的專案和裡面的報告。之後新寫的報告會自動出現。瀏覽器拿不到資料夾的完整路徑，所以要貼路徑。
- **移除資料夾**：只移除書架上的紀錄，不刪任何檔案。有保存版本的報告會留在書架上。
- **找不到的報告**：資料夾被搬走或刪掉時，卡片變淡並標示「找不到資料夾」，不會消失；搬回來就恢復。
- `open` 開報告時，也會把那個專案加入書架。

### 報告版本

報告寫作時以資料夾裡的檔案為準。書架另外保存**版本**：某一刻的完整內容（`guide.json`、`diff.json`、站檔、圖檔和當時的頁面），保存後內容不再改。

- **自動保存**：內容和已存的版本都不同、code-mentor 的 `check` 沒有錯誤（寫完了）、而且 2 分鐘沒再修改時，自動存一版。每份報告保留最近 20 個自動版本。
- **完成版**：在卡片的「版本」清單把任一版標為完成版，可加標籤（例如「交給 PM」）。每份報告只有一個完成版。完成版、有標籤的版本、手動保存的版本不會被自動刪除。
- **保存目前版本**：草稿還沒寫完也想先留一份時用。
- **打開版本**：`/r/<報告 id>/v/<版號>/`，看到的是當時的報告，不用讓 AI 重寫。報告資料夾不見時，卡片直接打開完成版（沒有就最新一版）。
- 版本的頁面停在保存當時的版面，不會跟著之後的 code-mentor 更新。

書架記錄在 `~/.code-mentor/shelf.db`（SQLite，Node 內建的 `node:sqlite`，所以需要 Node 22.13 以上）。
- 報告的 `guide.json`、站檔或 code-mentor 的頁面程式比 `index.html` 新時，打開前會先重建。寫導讀時要存檔就自動更新，請用 `code-mentor serve --dir`。
- 所有頁面關閉 30 分鐘後，服務自動停止（`open --idle <秒>` 調整，只在啟動服務時有用）。
- 執行中的服務版本和目前安裝的不同時，`open` 會提示；要用新版請先 `stop`。

## 頁內問答

- 收到問題才呼叫 AI。`--cli auto`（預設）依序找 OpenCode、Claude Code、Codex，也可用 `open --cli opencode` 指定。
- 答題只讀程式，不修改任何檔案：OpenCode 用 `code-mentor-qa` agent（只准 read、glob、grep），Claude Code 用 `--permission-mode plan`，Codex 用唯讀沙箱。
- **問題和相關程式碼片段會送到該 AI 的模型服務，可能產生費用。**
- 每個位置是一段獨立的對話，可以接著追問。回答下方顯示用了哪個 CLI、agent 和秒數；引用的 `檔名:行號` 對不上時會警告。
- 預設簡短回答；問題要求詳細、深入或說看不懂時，改用教學規則（`rules/qa.md`、`rules/qa-teaching.md`）。
- **工作階段規則：**每個「問答」按鈕有自己的工作階段，同一按鈕的追問共用它。
- **封存：**按視窗上方的「封存」會清空畫面，AI 下一題從頭開始。這段對話有問題還沒回答完時不能封存。
- **還原：**封存的問答收在同一個視窗最上方的「已封存（N 題）」。按「還原」會全部放回；之後 AI 只會拿到最近 3 組問答，不會接回舊的工作階段。
- **永久刪除：**確認後，只從磁碟刪掉這段對話已封存的問題和回答，無法復原。
- 封存時只會刪除 OpenCode 的舊工作階段；Claude Code 和 Codex 的工作階段不會刪除。
- 問答紀錄存在各報告資料夾的 `qa/`。
- 頁面左下的開關只隱藏問答介面，不會停止服務。

### 手動接答

不想自動呼叫模型時，用 `code-mentor-shelf open --answer off` 啟動。問題會排隊，由 AI 在對話裡接答：

```bash
code-mentor-shelf qa wait --dir "<報告資料夾>"                          # 收到問題就結束
code-mentor-shelf qa answer --dir "<報告資料夾>" --id <問題 id> --file <回答.md>
```

## 和 code-mentor 的介面

- 從 `@edemilorhea/code-mentor/api` 匯入 `workDir`、`loadWork`、`resolveRef`、`runBuild`、`rootOf`、`viewerStamp`。這些是兩個套件之間的契約。
- 報告頁送出時，在 `</body>` 前插入 `templates/css-qa.css` 和 `templates/js-qa.js`。`js-qa.js` 和報告的程式在同一個全域範圍，使用報告的 `h`、`inl`、`codeHtml`、`EXT`、`RULES`、`lsGet`、`lsSet`、`byId`、`VW_ST`。code-mentor 改這些名字時，要同步改這裡。
- 問答按鈕由報告畫出（code-mentor 的 `qaBtn`），預設隱藏；`js-qa.js` 加上 `html.qa-on` 才顯示。

## 開發

這個套件和 code-mentor 在同一個 repo（npm workspaces）。在 repo 根目錄執行一次 `npm install`，`@edemilorhea/code-mentor` 就會連到 `packages/code-mentor`。

```bash
npm run selftest -w packages/shelf
```
