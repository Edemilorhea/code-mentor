# 即時預覽（`serve`）

使用者要即時預覽時讀一次。

**即時預覽（只在使用者要求時）**：使用者說「邊寫邊看」「開 serve」「即時預覽」才啟動 `code-mentor serve`，不要自己預設開。
- `serve` 是常駐程序，絕對不要在前景執行（會卡住整個工作階段）。Windows 用 `Start-Process -PassThru -WindowStyle Hidden code-mentor -ArgumentList serve` 並記下 PID；macOS/Linux 用 `nohup code-mentor serve > .code-mentor/serve.log 2>&1 &`（serve 啟動時固定在當下的工作資料夾；換分支 collect 後要看新分支，就停掉舊的再開一個） 並記下 `$!`。
- 啟動前先檢查 4173 是否已有 code-mentor serve 在跑，有就沿用，不要重複開。啟動後用有時限的請求確認 `http://127.0.0.1:<port>/` 回應 200，再把網址給使用者。
- 開著 serve 時，每次存 `guide.json` 會自動重建，**不必再跑 `build`**；交付前仍要跑 `check` 修到 0 錯誤，並跑一次 `build` 留下正式檔案。
- 結束工作或使用者說停止時，只結束你記下的那個 PID；不要殺任何沒確認過的程序。

## 頁內問答（serve 才有）

用 serve 開的報告，每一站標題和每則說明右上角都有「問答」按鈕，點了開一個浮動的對話視窗，同一個位置的問答是同一段對話（`thread`），可以接著追問。`qa wait` 印出的每個問題會附上同一段對話先前的問與答。直接開 `index.html` 檔案時沒有這個功能，只有「看不懂」複製按鈕。問題存在 `<報告資料夾>/qa/questions.jsonl`，回答在 `qa/answers.jsonl`。

**開始聽：預設就聽，不用問。** 只要你開了 serve（或使用者說他開著 serve 在看報告），就立刻開始聽；`qa wait` 每次結束（有問題、或時間到）都馬上再開一個，直到使用者說不用聽或工作結束。頁面左下角的問答膠囊是使用者自己的開關，關掉只會藏起頁面上的問答按鈕，你這邊照樣聽。
1. 在背景執行 `code-mentor qa wait --dir <報告資料夾>`（這是有時限的指令，預設最多 1800 秒；有新問題就印出來並結束）。這一步用 shell，不用 code_mentor 工具，因為工具會卡住對話。Claude Code 用 Bash `run_in_background`；OpenCode 用 shell 的 background；Codex 直接執行並設足夠的 timeout。
2. 頁面左下角會顯示「AI 在聽」。沒有 `qa wait` 在跑時顯示「AI 沒在聽」，問題會先排隊，下次 `qa wait` 一開始就會拿到。
3. `qa wait` 時間到、沒有新問題：不用告訴使用者，直接再開一個。

**回答一個問題**（`qa wait` 結束並印出問題時）：
1. 先讀程式再答：用 `show` 看那個檔案或站，必要時讀原始檔與呼叫端。不要憑記憶回答。
2. 把回答寫成 Markdown 暫存檔：先給答案，再引用 `檔案:行號`。頁面支援 `code`、**粗體**、清單。
3. `code-mentor qa answer --dir <報告資料夾> --id <問題 id> --file <暫存檔>`。
4. 在對話裡用一行告訴使用者回答了哪個問題。
5. 全部回答完，再在背景執行一次 `qa wait` 繼續聽。

**問題其實是要改內容**（例如「這則說明寫錯了，改成…」）：照 `references/update.md` 改 `stations/<站 id>.json` 或 `guide.json`（serve 會自動重建），再用 `qa answer` 說明改了什麼。

**停止**：使用者說不用聽了，就不要再開 `qa wait`；正在跑的那個只結束你記下的程序。
