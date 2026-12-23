# 即時預覽與成品交付（`serve`）

`serve` 只做一件事：寫導讀時的即時預覽。`guide.json` 或 `stations/` 站檔存檔後，它會自動重建，頁面自己重新整理。它不回答問題，也不呼叫任何 AI。

## 什麼時候開

- 第 3.5 步照 `SKILL.md`「怎麼開報告」開草稿，不開 `serve`。
- 製作途中，只有使用者要求「邊寫邊看」時才啟動。不要因為中途 `build` 自動開服務。
- 第 8 步交付成品：照 `SKILL.md`「怎麼開報告」（有書架開書架，沒有才開單檔），不開 `serve`。

## 啟動

1. 把 `collect` 回報的資料夾轉成絕對路徑，不依賴最近一次 `collect`。
2. 先查有沒有可重用的預覽：限時 2 秒請求 `GET /api/serve`。只有回傳的 `workDir` 和本次報告的絕對路徑相同時才重用。4173 被占用、或首頁回應 200，都不足以辨識是哪份報告。不要停止別人的服務。
3. 沒有可重用的預覽時，在背景啟動：

   ```text
   code-mentor serve --dir "<報告資料夾絕對路徑>" --idle 1800
   ```

   - Windows：用 `Start-Process -PassThru -WindowStyle Hidden` 直接啟動 `node.exe`，入口用已安裝的 `code-mentor` 套件內 `bin/code-mentor.mjs` 絕對路徑。`-ArgumentList` 用單一字串，入口和 `--dir` 路徑各包雙引號。用 `-RedirectStandardOutput`、`-RedirectStandardError` 分別寫到本次專用的兩個暫存檔，記下回傳程序的 `.Id`。不要用 `cmd /c` 拼接路徑。
   - macOS／Linux：用 `nohup` 在背景執行，標準輸入接到 `/dev/null`，輸出導向本次專用的暫存紀錄，立即記下 `$!`。任何平台都不要在前景等服務結束。
4. 從啟動輸出取得實際的 `http://127.0.0.1:<port>/`，連接埠可能不是 4173。限時 10 秒內確認程序仍在執行、`GET /api/serve` 的 `workDir` 符合第 2 點、首頁回應 200。不要用持續連線的 `/__events` 探測。
5. 成功後開啟並回報網址。失敗時清理本次啟動的程序，說明原因，改開離線檔。

`--idle 1800` 表示連續 30 分鐘沒有頁面開著才結束。使用者要求停止時，先核對程序身分，只停止本次啟動並記錄的 PID，不要依連接埠殺程序。

## 使用者想在頁面上問 AI

頁內問答由書架提供。已裝書架時，照 `SKILL.md`「怎麼開報告」開的頁面就能問。沒裝時告訴使用者：另裝 `@edemilorhea/code-mentor-shelf`，再執行 `code-mentor-shelf open "<報告資料夾絕對路徑>"`。不要自己安裝，也不要在主對話代答。
