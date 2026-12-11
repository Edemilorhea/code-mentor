# Spec：報告顯示深度等級 badge

- 日期：2026-11-27
- 狀態：待實作
- 範圍：報告模板（HTML）、`guide.md`、`--help` 說明。不改 `collect`、`check`、`diff.json`、`guide.json` 格式。

## 1. 目標

讀者打開報告時，馬上知道這份寫到哪個深度，不必讀完才發現缺內容。

## 2. 三個等級的定義

報告、`--help`、skill 都用同一份定義。

| 等級 | 適合 | 報告裡有 |
|---|---|---|
| 概覽 | 小功能、簡單修改，看一下就好 | 功能總覽、每站三句說明、每個檔案屬於哪一站。沒有行註解 |
| 導讀 | 較大的功能，需要了解機制 | 概覽全部，加上逐段行註解、呼叫鏈、主線、必要的機制 |
| 教學 | 要學到懂 | 導讀全部，加上語法說明、規則說明、邏輯導讀分頁 |

等級仍由使用者指定，未指定時是「導讀」。工具不依檔案數自動決定（見第 6 節）。

## 3. 資料來源

- 讀 `guide.json` 的 `depth`。
- 沒有 `depth` 時顯示「導讀」，與 `check` 的預設一致。
- `depth` 不合法時 `check` 已經報錯並中止 `build`，模板不用另外處理。

## 4. 修改

### 4.1 HTML：`templates/js-app.js` 的 `head()`

- 在 `.tabbar` 內、`nav.tabs` 右側加一個 badge：
  ```html
  <span class="depth-badge" data-depth="導讀" title="較大的功能：逐段行註解、呼叫鏈、主線與必要的機制。">導讀</span>
  ```
- 放在 `.tabbar` 是因為它固定在畫面上方（`js-app.js` 第 681 行用它算捲動位置），切換或捲動任何分頁都看得到。放在 `header.top` 會被捲走。
- tooltip 文字取第 2 節「報告裡有」那一欄。
- 三個等級的文字放成一個常數，`head()` 只查表：
  ```js
  var DEPTH = G.depth || '導讀';
  var DEPTH_INFO = {
    '概覽': '小功能或簡單修改：每站三句說明，沒有行註解。',
    '導讀': '較大的功能：逐段行註解、呼叫鏈、主線與必要的機制。',
    '教學': '導讀全部內容，加上語法說明、規則說明與邏輯導讀分頁。'
  };
  ```
- 標題上方的 eyebrow 目前固定寫「Code 導讀」（第 56 行），和等級名稱「導讀」撞名。改成「Code Mentor」，避免讀者以為這份一定是導讀等級。`guide.md` 沒有標題時的預設「Code 導讀」（`build-md.mjs` 第 42 行）同樣改。

### 4.2 CSS：`templates/report.css`

- `.depth-badge`：小圓角膠囊，`margin-left:auto` 推到右邊。
- 三個等級用 `[data-depth]` 分色，用現有變數，不新增色票：
  - 概覽：`--sunken` 底、`--fg` 字。
  - 導讀：`--accent-soft` 底、`--accent` 字。
  - 教學：`--accent-fill` 底、`--on-accent` 字。
- badge 上一定寫出等級文字。顏色只是輔助，色盲也能分辨。
- 亮色與暗色主題都要檢查對比。

### 4.3 Markdown：`lib/build-md.mjs`

- 第 43 行「基準：…」那一行之前加一行：
  ```
  > 深度：導讀（較大的功能：逐段行註解、呼叫鏈、主線與必要的機制。）
  ```
- 定義只寫一份：把 `DEPTH_INFO` 放進 `lib/prompt-help.mjs`，和現有的 `DEPTHS` 放一起。`build-md.mjs` 直接 import；HTML 由 `build-html.mjs` 注入模板。

### 4.4 說明文件

- `skill/code-mentor/references/prompt-help.md`「一、先選深度」的「適合」欄，改成第 2 節的定義。
- `skill/code-mentor/SKILL.md`「深度等級」：加一句「報告右上角會顯示等級」。

## 5. 驗收

`lib/selftest.mjs` 加以下斷言：

1. `depth` 分別是 `概覽`、`導讀`、`教學` 時，`buildHtml` 輸出含 `class="depth-badge"` 和對應的 `data-depth`。
2. 沒有 `depth` 時，`data-depth="導讀"`。
3. `buildMd` 輸出含 `> 深度：<等級>`。

手動檢查：

1. 三個等級各 `build` 一次並打開 `index.html`：右上角顯示對應文字，滑過出現 tooltip。
2. 切換功能總覽、依情境、依檔案、機制，並捲到底：badge 一直看得到。
3. 亮色、暗色主題都看得清楚。

## 6. 不做的事

- **不依檔案數自動決定等級。** 等級表示讀者要讀多深，不表示功能大小。小修改也可能需要教學。要改成依檔案數「建議」等級，另開需求。
- **badge 不顯示完成度**（例如「還有 8 站沒寫講解」）。見第 7 節。

## 7. 相關但另開的問題

這次的需求起因是一份「導讀」等級的報告，各站講解還沒寫，讀者看不懂。badge 只說明等級，不說明內容寫完沒有。可另外考慮：`check` 還有「站沒有講解」的警告時，`build` 在報告頂端顯示「尚未完成：N 站沒有講解」。