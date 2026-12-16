# code-mentor

這個 repo 有兩個 npm 套件：

| 套件 | 做什麼 | 說明 |
|---|---|---|
| [`@edemilorhea/code-mentor`](packages/code-mentor/README.md) | 把一次修改或一個模組寫成情境導向的導讀報告（離線 HTML 加 Markdown） | 只產出報告，不開常駐服務、不呼叫 AI |
| [`@edemilorhea/code-mentor-shelf`](packages/shelf/README.md) | 報告的本機閱讀服務：一台服務開所有報告，在頁面上直接問 AI | 需要 code-mentor |

分界：寫導讀需要的放 code-mentor；報告寫完後、需要常駐服務或會呼叫 AI 的放 code-mentor-shelf。

## 開發

```bash
npm install          # 建立 workspaces 連結：shelf 直接使用 packages/code-mentor 的程式
npm run selftest     # 兩個套件的 selftest
```
