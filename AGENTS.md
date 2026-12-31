# AI 開發須知

只記程式看不出來的事。決定的理由在 [DECISIONS.md](DECISIONS.md)。

## 保護用戶的世界

- 專案裡的 `servers/`、`backups/`、`地圖備份/` 是用戶真正在玩的資料，不進版控。開發與測試只能讀，要寫入就先複製到暫存資料夾。
- 會更換檔案的動作一律走 `src/lib/swap.ts`（先放暫存、可退回、中斷後能復原），不要直接覆寫伺服器資料夾。
- 會改伺服器檔案的動作要經過 `ServerManager`：要停止才能做的用 `reserve`，需要顯示進度的用 `exclusive`，執行中也能做的短修改用 `edit`；否則會和啟動、備份互撞。
- 更換或刪除世界前要呼叫 `release`，否則地圖程序可能還開著檔案。

## 測試

- 測試用伺服器的 `server-ip` 一定要設 `127.0.0.1`。否則 Windows 會在用戶螢幕跳出防火牆詢問，而且會留下擋住該 `java.exe` 的規則。
- 真伺服器測試一個情境一個檔案，由檔案之間平行。同一檔內不要用 `test.concurrent`：`onTestFinished` 會掛到別的測試，把還在用的暫存資料夾刪掉。
- 介面測試一律用 `tests/e2e/launch.ts` 開程式：它把視窗移到螢幕外、把伺服器限定在本機，並讓資源回收筒改成直接刪除。`npm run dist` 會用同一套流程再測一次打包後的程式。

## 容易踩錯

- Mojang 的下載主機會輪流給出多個位址，有的可能連不上。對外請求都走 `src/lib/http.ts`，不要直接用 `fetch`。
- Java 的輸出會混用 UTF-8 與系統編碼，要經過 `createLineDecoder`。
- 1.14 以前的 `server.jar` 沒有 `version.json`，版本要從 `MinecraftServer.class` 讀；資料夾名稱不可信。
- 舊版伺服器開新版世界、或遇到損壞的 `level.dat`，可能不報錯就弄壞或重建世界，所以啟動前一定要經過 `assertWorldFits`。
- 記錄程序編號時要連同啟動時間一起比對（`isStillRunning`），重開機後編號會被別的程式用走。
- 1.16.5 以前的伺服器讀不懂 `server.properties` 裡直接寫的中文，會另開一個亂碼名稱的新世界。寫入一律走 `src/lib/propertiesFile.ts`。
- 使用者看得到的字都放在 `src/shared/i18n/`，三種語言一起改；以繁體中文的鍵為準。
