# 即時預覽與成品交付（`serve`）

第 3.5 步照原流程開草稿 HTML。製作途中只有使用者要求「邊寫邊看」時才啟動預覽，不要因為中途 `build` 自動開頁面。`guide.json` 或 `stations/` 站檔存檔後會自動重建預覽。第 8 步仍須先確認 `check` 為 0 錯誤、正式 `build` 成功，再開成品網址。

## 確認報告並啟動

1. 把 `collect` 回報的資料夾轉成絕對路徑，不依賴最近一次 `collect`。先查已有服務的實際網址，限時 2 秒請求 `GET /api/qa`。只有回傳的 `workDir` 與本次報告的絕對路徑相同、啟動設定相符且首頁就緒時才重用。若缺少 `workDir`、路徑不符或請求失敗，不要重用。4173 被占用或首頁回應 200 都不足以辨識報告。不要停止別人的服務。
2. 沒有可重用的服務時，在背景啟動下列指令。`--cli` 填執行這份 skill 的工具：OpenCode 用 `opencode`，Claude Code 用 `claude`，Codex 用 `codex`。只有使用者手動啟動且省略 `--cli` 或指定 `auto` 時，才依序找 `opencode`、`claude`、`codex`。

   ```text
   code-mentor serve --dir "<報告資料夾絕對路徑>" --cli <opencode|claude|codex> --idle 1800
   ```

   - Windows：用 `Start-Process -PassThru -WindowStyle Hidden` 直接啟動 `node.exe`，入口用已安裝的 `code-mentor` 套件內 `bin/code-mentor.mjs` 絕對路徑。`-ArgumentList` 用單一字串，入口和 `--dir` 路徑各包雙引號。用 `-RedirectStandardOutput`、`-RedirectStandardError` 分別寫到本次專用的兩個暫存檔，記下回傳程序的 `.Id`。不要用 `cmd /c` 拼接路徑，也不要把啟動包裝器的 PID 當成服務 PID。
   - macOS／Linux：用 `nohup` 在背景執行上述指令，將標準輸入接到 `/dev/null`，輸出與錯誤導向本次專用的暫存紀錄，立即記下 `$!`。任何平台都不要在前景等服務結束。
3. 從啟動輸出取得實際的 `http://127.0.0.1:<port>/`，連接埠可能不是 4173。限時 10 秒內確認程序仍在執行、`GET /api/qa` 的 `workDir` 符合第 1 點且首頁 GET 回應 200，每次請求最多 2 秒。不要用持續連線的 `/__events` 探測。
4. 成功後開啟並回報該網址（Windows `Start-Process`、macOS `open`、Linux `xdg-open`），附上離線 `index.html` 路徑。啟動失敗、逾時或無法確認報告時，清理本次啟動的程序，說明原因，改開正式建置的離線檔。離線檔沒有頁內問答或即時更新。

交付後保留服務。`--idle 1800` 表示連續 30 分鐘沒有頁面維持 SSE 即時更新連線才結束，不是 30 分鐘沒提問就結束。使用者要求停止或啟動失敗時，先核對程序身分，只停止本次啟動並記錄的 PID，不要依連接埠殺程序。

## 頁內問答

`serve` 預設內建自動答題，收到問題才呼叫模型。**主對話不要啟動 `qa wait`，也不要輪詢或代答。** OpenCode 需要新的 `code-mentor-qa` agent；若缺少，請使用者執行 `code-mentor setup --target opencode` 後重開 OpenCode。

每站、每個檔案、每則說明各有獨立的 session，同一位置可接著追問。頁面會顯示進度，失敗可重試；有引用警示時請核對原始碼。頁面開關 `dg.qa` 只隱藏問答介面，不會停止服務或停用自動答題。

自動答題由程式附上 `qa.md`；要求深入解釋或表示沒看懂時，再附上 `qa-teaching.md`。不用另裝教學 agent 或 skill。預設只引用 `檔名:行號`，本題明確要求才列路徑。

提醒使用者：提問可能將問題和相關程式碼片段傳給模型服務並產生費用。答題只讀，不修改程式碼或報告。需要修改報告時，請使用者回主對話另行提出。

**手動例外**：只有使用者自行用 `serve --answer off` 啟動，且明確要求手動接答時，才執行一次 `code-mentor qa wait --dir "<報告資料夾>"`。收到問題後先用 `show` 核對內容，依上面的規則讀 `qa.md`，需要時加讀 `qa-teaching.md`。以 Markdown 寫出答案和 `檔名:行號` 引用，再用 `code-mentor qa answer --dir "<報告資料夾>" --id <問題 id> --file "<回答檔>"` 回覆。收到問題或逾時後都不要自動重開等待。
