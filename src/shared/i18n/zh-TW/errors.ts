export const errors = {
  unexpected: '發生沒預料到的問題，可以再試一次。詳細內容在「程式設定」的記錄檔裡：{detail}',
  cancelled: '已取消。',
  offline: '連不上 {host}。檢查網路後再試一次。',
  'http-status': '{host} 暫時無法提供資料（{status}）。過一會兒再試。',
  'download-corrupt': '下載的檔案不完整，已經丟棄。請再試一次。',
  'disk-full': '硬碟空間不夠。清出一些空間後再試，原本的檔案沒有被更動。',
  'file-locked': '「{file}」正被其他程式使用。關閉那個程式後再試。',
  'permission-denied': 'Windows 不讓程式寫入這個位置。{file}',
  'server-not-found': '找不到這台伺服器，資料夾可能被移走了。',
  'server-running': '伺服器還在執行。先停止它再做這件事。',
  'server-not-running': '伺服器沒有在執行。',
  'server-busy': '這台伺服器正在處理別的工作，等它完成再試。',
  'servers-active': '還有伺服器在執行。先全部停止，才能更換資料夾。',
  'name-invalid': '「{name}」不能當名稱。不要用 \\ / : * ? " < > |，也不要以句點結尾。',
  'name-taken': '已經有「{name}」了，換一個名稱。',
  'eula-required': '要先同意 Minecraft EULA 才能啟動。',
  'port-in-use': '連接埠 {port} 正被其他程式使用。關閉那個程式，或在設定換一個連接埠。',
  'port-shared': '「{owner}」正在使用連接埠 {port}。先停止它，或在設定換一個連接埠。',
  'jar-missing': '資料夾裡找不到伺服器的 jar 檔案。',
  'version-unavailable': '這個版本目前無法下載（{version}）。',
  'java-unavailable':
    '沒有適合這台伺服器的 Java，也無法自動下載。到設定的「啟動與 Java」選擇電腦上的 java.exe。',
  'java-download-failed': '下載 Java {major} 失敗。檢查網路後再試一次。',
  'start-timeout': '伺服器太久沒有準備好。打開控制台看看它停在哪裡。',
  'launch-script-invalid':
    '看不懂 {file} 裡的這段內容：{detail}。到設定的「啟動與 Java」按「重建啟動設定」。',
  'memory-invalid': '記憶體設定不正確。最小值不能大於最大值，也不能超過電腦的記憶體。',
  'world-not-found': '找不到世界「{name}」。',
  'world-newer-than-server':
    '這個世界是用較新的版本（{world}）存檔的，用 {server} 打開會損壞地圖，所以沒有啟動。把伺服器換成相同或更新的版本就能玩。',
  'downgrade-refused': '不能從 {from} 換回較舊的 {to}，舊版本會弄壞世界。',
  'kind-change-refused': '不能直接把 {from} 換成 {to}。',
  'trash-failed': '無法移到資源回收筒，檔案可能正被使用。沒有刪除任何東西。',
  'trial-run-failed': '新版本試跑沒有成功，已經換回原本的版本，世界沒有改變。原因：{cause}',
  'mods-unsupported': '這種伺服器不能安裝模組或外掛。',
  'world-in-use': '「{name}」是目前使用中的世界，不能刪除。',
  'archive-unsafe': '這個壓縮檔裡有不安全或 Windows 不能用的檔名（{file}），所以沒有解開。',
  'archive-too-large': '裡面的檔案太多或太大，超過程式能處理的範圍，所以沒有使用它。',
  'archive-no-world': '這裡面沒有 Minecraft Java 版的世界。世界資料夾裡應該有 level.dat。',
  'archive-corrupt': '壓縮檔損壞，無法解開。重新下載一次再試。',
  'backup-incomplete': '有檔案沒有備份成功，所以這份備份已經丟棄。原本的世界沒有改變。',
  'backup-not-found': '找不到這份備份，它可能已經被移走。',
  'backup-corrupt': '這份備份損壞，不能用來還原。選另一份試試。',
  'restore-rolled-back': '還原沒有完成，已經回到還原前的樣子。',
  'restore-would-overwrite':
    '還原會蓋掉另一個世界「{name}」，所以沒有動手。先把那個世界的資料夾移到別處再還原。',
  'restore-unprotected': '現有的「{file}」沒有備份到，所以沒有還原。原本的檔案都沒有改變。',
  'save-timeout': '伺服器太久沒有回報存檔完成，所以取消這次備份。',
  'property-invalid': '「{value}」不能用在 {key}。',
  'player-not-found': '找不到叫「{name}」的 Minecraft 帳號。檢查拼字。',
  'player-lookup-failed': '現在連不上 Mojang，查不到「{name}」。過一會兒再試。',
  'player-not-joined':
    '「{name}」最近沒有進來過，而這台伺服器沒有驗證正版帳號，現在設定會設到別人身上。等他進來後再設定，或先停止伺服器再改。',
  'player-change-unconfirmed':
    '伺服器沒有套用「{name}」的變更。打開控制台看它怎麼回應，再試一次，或先停止伺服器再改。',
  'whitelist-incomplete':
    '這些玩家加不進白名單：{names}。怕他們進不來，所以白名單還沒開啟；另外 {count} 位已經加入。可以再試一次，或直接打開「只讓白名單的人進來」。',
  'whitelist-not-switched':
    '伺服器沒有切換白名單。打開控制台看它怎麼回應，再試一次，或先停止伺服器再改。',
  'ip-invalid': '「{ip}」不是正確的 IP 位址。請填像 203.0.113.7 這樣的四組數字。',
  'list-corrupt':
    '{file} 的內容損壞，為了不弄丟名單，沒有更動它。從備份還原玩家名單，或手動修正檔案。',
  'directory-unavailable': '打不開這個資料夾：{path}',
  'world-name-unsafe':
    '世界資料夾名稱「{name}」不能用。到設定的 level-name 改成一般的資料夾名稱，不要含斜線，也不要用 mods、plugins 這類既有資料夾。',
  'running-elsewhere':
    '這台伺服器正在程式外面執行，例如直接雙擊了 start.bat。先在那個視窗輸入 stop，等它關閉再試。',
  'swap-incomplete':
    '更換檔案時被中斷，原本的檔案還完整保留在 {folder}。關閉使用這台伺服器檔案的程式後再按一次啟動，就會自動放回去。',
  'swap-record-damaged':
    '上次更換檔案的紀錄損壞，為了安全沒有更動任何東西。原本的檔案可能在 {folder} 裡 old- 開頭的資料夾。',
  'backup-interrupted': '備份途中伺服器停止了，這份備份不完整，已經丟棄。停止後再備份一次。',
  'backups-inside-servers':
    '備份不能放在伺服器資料夾裡面，否則刪除伺服器時會一起不見。選另一個資料夾。',
  'inside-program': '這是程式自己的安裝資料夾，更新或解除安裝時會動到它。選另一個資料夾。',
};
