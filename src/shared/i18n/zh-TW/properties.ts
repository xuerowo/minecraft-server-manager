export const properties = {
  groups: {
    gameplay: '玩法',
    world: '世界',
    players: '玩家與權限',
    network: '連線',
    performance: '效能',
    resources: '資源包',
    advanced: '進階',
  },
  options: {
    peaceful: '和平',
    easy: '簡單',
    normal: '普通',
    hard: '困難',
    survival: '生存',
    creative: '創造',
    adventure: '冒險',
    spectator: '旁觀',
    'world-normal': '普通',
    'world-flat': '超平坦',
    'world-large-biomes': '巨型生態域',
    'world-amplified': '放大化',
    'compression-deflate': '標準壓縮（Deflate）',
    'compression-lz4': '快速壓縮（LZ4）',
    'compression-none': '不壓縮',
  },
  items: {
    gamemode: {
      label: '預設遊戲模式',
      help: '新玩家第一次進來時的模式。已經玩過的玩家會維持原本的模式。',
    },
    difficulty: {
      label: '難度',
      help: '影響怪物強度和飢餓。設為和平時不會出現怪物，飢餓值也不會下降。',
    },
    pvp: {
      label: '玩家互相傷害',
      help: '關閉後，玩家之間無法直接打傷對方。',
    },
    'allow-flight': {
      label: '允許飛行',
      help: '關閉時，生存玩家浮空太久會被踢出。有安裝飛行類模組或常因延遲被誤踢時再開啟。',
    },
    'force-gamemode': {
      label: '每次進入都套用預設模式',
      help: '開啟後，玩家每次進來都會切回預設遊戲模式。',
    },
    'enable-command-block': {
      label: '指令方塊',
      help: '開啟後指令方塊才會運作。冒險地圖和小遊戲地圖通常需要開啟。',
    },
    'allow-nether': {
      label: '地獄',
      help: '關閉後，玩家無法經由傳送門前往地獄。',
    },
    'spawn-monsters': {
      label: '生成怪物',
      help: '關閉後，殭屍、骷髏等怪物不會自然出現。',
    },
    'spawn-animals': {
      label: '生成動物',
      help: '關閉後，牛、羊等動物不會自然出現。',
    },
    'spawn-npcs': {
      label: '生成村民',
      help: '關閉後，村民不會自然出現。',
    },
    'announce-player-achievements': {
      label: '公告玩家成就',
      help: '玩家達成成就時，在聊天室告訴所有人。',
    },
    'level-seed': {
      label: '世界種子',
      help: '決定地形長相。相同版本用相同種子會產生相同地形，留空則隨機。',
    },
    'level-type': {
      label: '世界類型',
      help: '決定新世界的地形樣式，例如普通或超平坦。',
    },
    hardcore: {
      label: '極限模式',
      help: '死亡後不能重生，只能旁觀，難度也會鎖定為困難。',
    },
    'spawn-protection': {
      label: '重生點保護範圍',
      help: '只有管理員能在世界重生點周圍這麼多格內蓋東西或破壞。0 表示不保護。沒有任何管理員時不會生效。',
    },
    'level-name': {
      label: '世界資料夾名稱',
      help: '伺服器要開啟哪個世界資料夾。改成不存在的名稱會產生一個新世界，原本的世界仍會保留。',
    },
    'generate-structures': {
      label: '生成結構',
      help: '關閉後，新世界不會有村莊、神殿等建築。',
    },
    'generator-settings': {
      label: '地形產生器設定',
      help: '自訂超平坦等世界的細節，要填 JSON。填錯會讓伺服器無法啟動，不確定就保留預設。',
    },
    'max-world-size': {
      label: '世界邊界上限',
      help: '世界邊界最遠能離中心幾格。一般不需要更改。',
    },
    'max-build-height': {
      label: '最高建築高度',
      help: '玩家最高能蓋到第幾格。',
    },
    'initial-enabled-packs': {
      label: '建立時啟用的資料包',
      help: '建立世界時要啟用的資料包，用逗號分隔。',
    },
    'initial-disabled-packs': {
      label: '建立時停用的資料包',
      help: '建立世界時不要自動啟用的資料包，用逗號分隔。',
    },
    'max-players': {
      label: '人數上限',
      help: '最多幾人能同時在線上。人數越多，需要的記憶體和上傳頻寬越多。',
    },
    'white-list': {
      label: '白名單',
      help: '開啟後，只有名單上的玩家能進來。和朋友玩時建議開啟。',
    },
    'online-mode': {
      label: '驗證正版帳號',
      help: '開啟時只有正版玩家能進來。關閉後任何人都能冒用別人的名字，包括管理員。切換後玩家可能會變成新角色，物品看起來像不見了。',
    },
    'enforce-whitelist': {
      label: '踢出不在白名單的人',
      help: '白名單更新時，把已在線上但不在名單裡的玩家踢出。',
    },
    'player-idle-timeout': {
      label: '閒置踢出時間（分鐘）',
      help: '玩家多久沒動作就踢出。0 表示不踢。',
    },
    'op-permission-level': {
      label: '管理員權限等級',
      help: '新增管理員時給的等級。1 可無視重生點保護，2 可用大部分作弊指令，3 可踢人和封鎖，4 可關閉伺服器。',
    },
    'function-permission-level': {
      label: '函式權限等級',
      help: '資料包裡的函式能使用哪個等級的指令。一般保留 2。',
    },
    'enforce-secure-profile': {
      label: '要求聊天簽章',
      help: '開啟時，沒有 Mojang 簽章金鑰的玩家無法進來。有些非官方啟動器的玩家會因此被擋。',
    },
    'previews-chat': {
      label: '聊天預覽',
      help: '玩家送出訊息前，先顯示伺服器處理後的樣子。',
    },
    'hide-online-players': {
      label: '隱藏線上名單',
      help: '在多人遊戲清單裡，不顯示目前有哪些玩家在線上。',
    },
    'prevent-proxy-connections': {
      label: '阻擋代理連線',
      help: '玩家登入 Mojang 和連到伺服器的網路不同時就拒絕。可能誤擋正常使用 VPN 的玩家。',
    },
    'chat-spam-threshold-seconds': {
      label: '聊天洗版門檻（秒）',
      help: '玩家短時間傳太多訊息會被踢出，數字越大越寬鬆。0 表示不踢。',
    },
    'command-spam-threshold-seconds': {
      label: '指令洗版門檻（秒）',
      help: '玩家短時間用太多指令會被踢出，數字越大越寬鬆。0 表示不踢。',
    },
    'broadcast-console-to-ops': {
      label: '讓管理員看到控制台指令結果',
      help: '在控制台執行指令時，把結果也傳給線上的管理員。',
    },
    'broadcast-rcon-to-ops': {
      label: '讓管理員看到 RCON 指令結果',
      help: '透過 RCON 執行指令時，把結果也傳給線上的管理員。',
    },
    'enable-code-of-conduct': {
      label: '顯示行為準則',
      help: '玩家進來前先顯示行為準則。內容放在伺服器的 codeofconduct 資料夾，每種語言一個文字檔。',
    },
    motd: {
      label: '伺服器介紹文字',
      help: '顯示在多人遊戲清單裡，伺服器名稱下方的文字。',
    },
    'server-port': {
      label: '連接埠',
      help: '玩家連線用的號碼。同一台電腦上每台伺服器都要不同。改了之後，路由器的轉發設定和給朋友的位址也要跟著改。',
    },
    'server-ip': {
      label: '綁定的 IP 位址',
      help: '只從電腦的某個網路位址接受連線。一般請留空，填錯會讓伺服器無法啟動。',
    },
    'enable-status': {
      label: '在清單顯示為上線',
      help: '關閉後，多人遊戲清單會顯示離線，但知道位址的人還是能進來。',
    },
    'enable-legacy-status': {
      label: '回應舊版的狀態查詢',
      help: '讓 1.7 以前的遊戲也能在清單看到伺服器上線。',
    },
    'accepts-transfers': {
      label: '接受其他伺服器轉來的玩家',
      help: '允許別的伺服器用轉移指令把玩家送過來。',
    },
    'allowed-connection-ids': {
      label: '允許的連線代號',
      help: '只接受位址中 @ 前面是這些代號的連線，用逗號分隔。留空表示不限制。',
    },
    'log-ips': {
      label: '紀錄玩家 IP',
      help: '關閉後，伺服器紀錄不會寫下玩家的 IP 位址。',
    },
    'rate-limit': {
      label: '每秒封包上限',
      help: '玩家每秒傳送的封包超過這個數量就踢出。0 表示不限制。',
    },
    'network-compression-threshold': {
      label: '網路壓縮門檻（位元組）',
      help: '資料大於這個大小才壓縮。數字越小越省頻寬，但處理器負擔較大。-1 表示完全不壓縮。',
    },
    'key-rotation-period-seconds': {
      label: '金鑰更換間隔（秒）',
      help: '伺服器多久更換一次連線金鑰。0 表示每次連線都用新的。',
    },
    'view-distance': {
      label: '視野距離（區塊）',
      help: '玩家最遠能看到多少區塊。調高看得更遠，但很吃記憶體和網路。覺得卡時先調低這項。',
    },
    'simulation-distance': {
      label: '模擬距離（區塊）',
      help: '離玩家多遠的生物、作物和機關還會運作。調低能明顯減輕處理器負擔。',
    },
    'pause-when-empty-seconds': {
      label: '沒人時暫停（秒）',
      help: '所有人離開多久後暫停世界，節省電腦資源。暫停時作物不會生長。-1 表示不暫停。',
    },
    'entity-broadcast-range-percentage': {
      label: '生物顯示距離（%）',
      help: '玩家能從多遠看到生物和其他玩家。調低可以減少網路用量。',
    },
    'max-tick-time': {
      label: '卡住多久就強制停止（毫秒）',
      help: '伺服器單次運算超過這個時間就自動停止，避免一直當住。-1 表示不檢查。',
    },
    'sync-chunk-writes': {
      label: '同步寫入世界',
      help: '開啟時存檔較慢，但斷電時比較不會損壞。建議保持開啟。',
    },
    'region-file-compression': {
      label: '世界存檔壓縮方式',
      help: '只影響之後寫入的資料。LZ4 比較快但檔案較大，不壓縮最占空間。',
    },
    'max-chained-neighbor-updates': {
      label: '連鎖更新上限',
      help: '一次方塊變化最多牽動多少次更新，用來避免當機機關。負數表示不限制。',
    },
    'use-native-transport': {
      label: 'Linux 網路加速',
      help: '只對 Linux 有效果，在 Windows 上開或關都一樣。',
    },
    'resource-pack': {
      label: '資源包網址',
      help: '玩家進來時提示下載的資源包。要填能直接下載 ZIP 檔的網址。',
    },
    'require-resource-pack': {
      label: '強制使用資源包',
      help: '開啟後，拒絕下載資源包的玩家無法進來。',
    },
    'resource-pack-prompt': {
      label: '資源包提示訊息',
      help: '詢問玩家是否下載時顯示的文字，格式是 JSON 文字元件。',
    },
    'resource-pack-sha1': {
      label: '資源包驗證碼（SHA-1）',
      help: '用來確認下載的檔案正確。更換資源包時要一起更新，否則玩家可能會用到舊的。',
    },
    'resource-pack-hash': {
      label: '資源包驗證碼',
      help: '用來確認下載的檔案正確。更換資源包時要一起更新。',
    },
    'resource-pack-id': {
      label: '資源包識別碼（UUID）',
      help: '用來區分不同的資源包。留空會自動產生。',
    },
    'enable-rcon': {
      label: '遠端控制台（RCON）',
      help: '讓其他工具從網路執行伺服器指令。內容沒有加密，請設定強密碼，也不要對外開放。',
    },
    'rcon-port': {
      label: 'RCON 連接埠',
      help: '遠端控制台使用的連接埠，不能和其他伺服器重複。',
    },
    'rcon-password': {
      label: 'RCON 密碼',
      help: '遠端控制台的密碼。留空時 RCON 不會啟動。',
    },
    'enable-query': {
      label: '狀態查詢（Query）',
      help: '讓監測網站或工具查詢人數、名單等資訊。一般不需要開啟。',
    },
    'query-port': {
      label: '查詢連接埠',
      help: '狀態查詢使用的 UDP 連接埠。',
    },
    'management-server-enabled': {
      label: '管理介面',
      help: '開啟官方的管理介面，讓外部工具控制伺服器。沒有使用這類工具就不用開啟。',
    },
    'management-server-host': {
      label: '管理介面位址',
      help: '管理介面接受連線的位址。localhost 表示只有這台電腦能連。',
    },
    'management-server-port': {
      label: '管理介面連接埠',
      help: '0 表示每次啟動自動選一個。',
    },
    'management-server-secret': {
      label: '管理介面金鑰',
      help: '外部工具連線用的金鑰，由 40 個英文字母或數字組成。留空會自動產生。',
    },
    'management-server-allowed-origins': {
      label: '管理介面允許的網頁來源',
      help: '哪些網頁可以連到管理介面，用逗號分隔。',
    },
    'management-server-tls-enabled': {
      label: '管理介面加密',
      help: '用 TLS 加密管理介面的連線。開啟時必須提供憑證檔。',
    },
    'management-server-tls-keystore': {
      label: '管理介面憑證檔',
      help: 'TLS 憑證檔（PKCS12 格式）的路徑。',
    },
    'management-server-tls-keystore-password': {
      label: '管理介面憑證密碼',
      help: '打開憑證檔需要的密碼。',
    },
    'status-heartbeat-interval': {
      label: '管理介面狀態通知間隔（秒）',
      help: '每隔多久向外部工具回報一次狀態。0 表示不回報。',
    },
    'status-contact-details': {
      label: '伺服器主人的聯絡方式',
      help: '附在伺服器狀態裡的聯絡資訊，任何查詢狀態的人都可能取得。遊戲畫面不會顯示。',
    },
    'bug-report-link': {
      label: '問題回報網址',
      help: '玩家在斷線畫面和暫停選單裡會看到的回報連結。留空就不顯示。',
    },
    'enable-jmx-monitoring': {
      label: 'JMX 效能監測',
      help: '讓 Java 監測工具讀取伺服器的運算時間。',
    },
    'text-filtering-config': {
      label: '聊天過濾設定',
      help: '官方 Realms 內部使用的功能，一般請留空。',
    },
    'text-filtering-version': {
      label: '聊天過濾設定版本',
      help: '聊天過濾設定的格式版本，一般保留 0。',
    },
    'snooper-enabled': {
      label: '傳送使用統計',
      help: '定期把匿名的使用資料傳給 Mojang。',
    },
  },
};
