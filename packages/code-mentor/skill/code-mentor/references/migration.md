# 產生檔與 Migration

`collect` 的表格有 migration 或產生檔（旗標 gen）時讀一次。每個深度等級都適用。

- 產生檔要有各檔的 `summary` 與 `explain`：說明它與本次資料模型變更的關係。例外：`*.Designer.cs` 和 `*ModelSnapshot.cs` 照下面「資料庫改動站」填 `skip`，不寫 `explain`。不要逐行讀或逐行重述數千行的 Designer／Snapshot。
- 對有實際 schema 行為的 migration，說清楚 `Up`／`Down` 中新增或移除的表、欄位、索引與外鍵，必要時解釋 `nullable`、`maxLength`、`onDelete` 等語法；對快照只講本次差異與用途。
- 有可確認的對應關係時，從 Entity 設定（Fluent API、屬性、`DbSet`）挑**關鍵行**對照 migration 行，寫在 `files[migration 路徑].mapping`。每筆 `from` = Entity 行、`to` = migration 行、`text` = 對應原因；沒有可靠對應時明說，不能為了每檔都有 mapping 而猜。
- 工具會自動從 `Up` 推出資料表變更圖，顯示在「資料表」分頁最下方的「這次結構變更」。同一份結果也用來標「這個功能用到的資料表」：新表的表名綠色，新增欄位綠色，修改欄位（`AlterColumn`）橘色。表有 `from.snapshot` 時，只認同一個 `Migrations/` 資料夾的 migration。

## 資料庫改動站

- 有 schema 改動時，另開一個主站「資料庫改動」，放在最後一個使用者動作之後。
- 這一站放每支 migration 主檔（`<時間>_<名稱>.cs`）。每支只回答三件事：
  1. 動到哪些表、欄位、索引。
  2. 會不會改既有資料（回填、加寬、轉型、刪除），以及沒套用時哪個功能會壞。
  3. `Down` 能不能完整還原。
- 不走 migration 的 schema 改動（seed 補欄位、手寫 SQL）也放在這一站。
- `*.Designer.cs` 和 `*ModelSnapshot.cs` 一律填 `files[path].skip`（「EF 產生的完整模型，內容與 Entity 相同」），並寫一句 `summary`。不寫 `explain`、不寫 `mapping`，也不放進任何站。
- 一定要寫 `guide.json` 的 `schemaChanges`。diff 有 migration 主檔而 `schemaChanges` 是空的，`check` 報錯。

```json
"schemaChanges": [{
  "db": "申報 / Base",
  "table": "AccountApplicationReview",
  "change": "新表 AccountApplicationReview",
  "why": "為什麼要這個改動",
  "ifMissing": "沒套用時會壞什麼",
  "how": "migration 20261204100133 或 seed：--portal authority",
  "station": "s13"
}]
```

- 每個 schema 改動一筆。`db`、`change`、`ifMissing`、`how` 必填，缺了 `check` 報錯。
- `table`：這個改動動到的表名，和 migration 裡的表名一樣。報告用它把 `why`、`ifMissing` 顯示在「資料表」分頁「這次結構變更」那張表的下面。migration 改了某張表、卻沒有任何一筆的 `table` 是它時，`check` 警告。不是表的改動（例如只加索引的 SQL）可以不填。
- `station`：講這個改動的站 id，通常是「資料庫改動」站。指到不存在的站時 `check` 報錯。
- 報告在「功能總覽」的業務規則後面顯示成表格：資料庫｜改動｜原因｜沒套用會怎樣｜怎麼套用｜站。

## 欄位

```json
"files": {
  "path/to/file": {
    "summary": "", "explain": "",
    "mapping": [{ "from": "f5#1:20", "to": "f9#1:14", "text": "Entity 這行產生 migration 那行" }]
  }
}
```

- `files[path].mapping`：Entity 設定行 ↔ Migration 語法行的對照，`from`／`to` 格式同 `see`。
