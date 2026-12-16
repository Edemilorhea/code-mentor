# 資料表（`tables`）

`導讀`／`教學` 等級：所有站（含主線）寫完之後、跑 `check`／`build` 之前讀這份，只讀一次。
報告的「資料表」分頁會列出這個功能讀寫的每一張表，不論這次有沒有改到它。讀者用它回答「這個功能最後存到哪些表、哪些欄位、值從哪裡來」。

## 怎麼找表

1. 從每一站的呼叫鏈往下追：前端 Service → 後端 Controller → Handler／Service → `DbContext`。
2. 用 grep 找存取點，不要讀整個 repo：
   - `DbSet<` 宣告：表對應哪個 Entity。
   - `context.Xxx.Add(`、`.Update(`、`.Remove(`、`.Where(`、`.FirstOrDefault`、`ExecuteUpdate`：誰讀、誰寫。
3. 這些檔案不在 `collect` 的收集範圍內也要追。用 grep 或讀單一檔案，不必重新 `collect`。
4. 只列這個功能讀寫的表。共用的查表（例如代碼表）只在功能真的讀它時列。
5. 確定功能不讀寫任何表時，不填 `tables`，改填 `noTables` 說明原因（例如「只改畫面排版」）。

## 欄位從哪裡來

- DbContext 所在的專案有 `Migrations/*ModelSnapshot.cs` 時，**一律用 `from`**，不要手抄型別：
  ```json
  "from": { "snapshot": "src/modules/Tenant/Infrastructure/Migrations/TenantContextModelSnapshot.cs", "entity": "CompanyScuser" }
  ```
  `snapshot` 是相對專案根目錄的路徑。`entity` 用 Entity 類別的短名或全名。`build` 會從 snapshot 讀出全部欄位的型別、Null、長度、PK／FK；`columns` 只寫用到的欄位與它們的說明。
- 沒有 snapshot 時：讀 Entity 類別與 `IEntityTypeConfiguration`／`OnModelCreating` 的設定，自己填 `type`、`nullable`、`maxLength`、`key`，並在 `evidence` 列出讀過的檔案路徑（必填）。

## 每個用到的欄位寫什麼

| 欄位 | 寫什麼 |
|---|---|
| `name` | 欄位名（snapshot 的欄位名或屬性名都可以，不分大小寫） |
| `meaning` | 這個欄位存什麼，用業務的話 |
| `source` | 值從哪裡來。使用者輸入寫「畫面欄位『xxx』→ API 欄位 yyy」；系統產生寫「系統產生：…」（例如「系統：確認授權時寫 1；註銷時改 2」）。`access` 是「讀取」時可以不填 |
| `values` | 狀態或代碼欄位的值對照，例如 `{ "1": "已授權", "2": "已註銷" }` |
| `rule` | 這個欄位服務哪條業務規則（`rules` 的 id，字串或陣列）。能對到規則時就填；報告在「意義」欄顯示「服務規則：Rn …」。`source` 照舊只寫值從哪個前端欄位來 |

`rules[].data` 指到的 `Table.Column` 一定要列在 `tables`：表要在 `tables` 裡（比對 `table`／`name`／`entity`），欄位要在這張表的欄位裡（有 `from` 時是 snapshot 的全部欄位）。找不到時 `check` 報錯。

## 表層級的欄位

```json
"tables": [{
  "id": "t1",
  "name": "CompanySCUser",
  "entity": "CompanyScuser",
  "database": "申報庫",
  "db": "Tenant-authority / TenantContext",
  "access": "寫入",
  "purpose": "這張表存什麼、這個功能為什麼用到它",
  "stations": ["s9", "p1"],
  "from": { "snapshot": "…/TenantContextModelSnapshot.cs", "entity": "CompanyScuser" },
  "columns": [{ "name": "Status", "meaning": "授權狀態", "source": "系統：確認授權時寫 1；註銷時改 2", "values": { "1": "已授權", "2": "已註銷" } }],
  "status": "verified"
}]
```

- `database`：表在哪個資料庫，例如「申報庫」「主管機關庫」。只有一個資料庫時可以不填。
  - 功能讀寫兩個以上資料庫時，**每張表都要填** `database`，否則 `check` 報錯。
  - 兩個庫有同名表（例如兩邊都有 `SCUser`）時，靠 `database` 區分，不要在表名加後綴。
  - 報告依 `database` 分組：每個資料庫一張關聯圖，表卡片也依資料庫分段。同一組裡，同一個 `db`（DbContext）的表排在一起。
- `db`：DbContext，例如 `Tenant-authority / TenantContext`。
- `access`：讀取、寫入或讀寫。
- `stations`：用到這張表的站或主線 id。
- `status`：讀到實作（看到 `Add`／`Update`／查詢那一行）時填 `verified`。只從命名或呼叫鏈推論、沒讀到實作時填 `unverified`。

## 跨資料庫的對應（`crossDbLinks`，選填）

頂層欄位。列出兩個資料庫之間靠程式對應、沒有 FK 的欄位。報告把它顯示在各組關聯圖之後，欄位是「從｜到｜怎麼對應｜規則」。

```json
"crossDbLinks": [{
  "from": "申報庫.CompanyEvent.SupervisorCode",
  "to": "主管機關庫.<表>.<欄位>",
  "text": "怎麼對應",
  "rule": "R8"
}]
```

- `from`／`to`：`資料庫.表.欄位`。開頭的資料庫名稱要和 `tables` 的 `database` 一樣，不一樣時 `check` 警告。
- `rule`（選填）：這個對應服務哪條業務規則。

`check` 會檢查：snapshot 與 entity 存在、列出的欄位在 snapshot 裡、沒有 `from` 時有 `evidence` 與 `type`、`access` 與 `stations` 合法；用到的欄位缺 `meaning` 或 `source` 時警告。
