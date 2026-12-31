export const diagnosis = {
  'out-of-memory': {
    title: '記憶體不夠用',
    what: '伺服器把分配到的 {memory} 記憶體用完了，所以停止運作。',
    next: '到「設定」把記憶體上限調高 1 到 2 GB 再啟動。如果已經很高，試著調低視野距離，或減少模組。',
  },
  'not-enough-system-memory': {
    title: '電腦的記憶體不夠分配',
    what: '這台電腦目前騰不出 {memory} 給伺服器，所以無法啟動。',
    next: '先關掉其他占記憶體的程式再試一次，或到「設定」把記憶體調低。',
  },
  'port-in-use': {
    title: '連接埠 {port} 已被占用',
    what: '另一個程式正在使用連接埠 {port}，通常是另一台伺服器還開著。',
    next: '先停止另一台伺服器，或到「設定」換一個連接埠再啟動。',
  },
  'java-too-old': {
    title: 'Java 版本太舊',
    what: '這台伺服器需要 Java {required} 或更新的版本。',
    next: '到「設定」把 Java 改成自動，程式會下載合適的版本，不會動到電腦原本的 Java。',
  },
  'java-too-new': {
    title: 'Java 版本太新',
    what: '這台伺服器不支援目前的 Java，要用 Java {required} 才能啟動。',
    next: '到「設定」把 Java 改成自動，程式會下載合適的版本，不會動到電腦原本的 Java。',
  },
  'java-args-invalid': {
    title: 'Java 參數有誤',
    what: 'Java 看不懂「{argument}」這個參數，或它和其他設定互相衝突。',
    next: '到「設定」的 Java 參數把它刪掉或改正。如果不確定，把整欄清空就會恢復預設。',
  },
  'java-missing': {
    title: '找不到可用的 Java',
    what: '指定的 Java 不存在，或已經不能執行。',
    next: '到「設定」把 Java 改成自動，程式會下載合適的版本。',
  },
  'world-newer': {
    title: '世界的版本比伺服器新',
    what: '這個世界用較新的 Minecraft 開過，舊版伺服器無法讀取。硬開會弄壞世界，請不要反覆嘗試。',
    next: '把伺服器升級到世界的版本，或到「世界與備份」還原成舊版時的備份。',
  },
  'world-locked': {
    title: '世界正在被另一個程式使用',
    what: '同一個世界已經有另一台伺服器或程式開著，為了避免存檔損壞，這次沒有啟動。',
    next: '關掉正在使用這個世界的伺服器或遊戲再試一次。如果都關了還是這樣，重新開機就會解除。',
  },
  'world-corrupt': {
    title: '世界存檔損壞',
    what: '伺服器讀不到這個世界的主要資料，檔案可能在當機或斷電時壞掉了。',
    next: '到「世界與備份」還原最近一份正常的備份。還原前程式會先保留目前的檔案。',
  },
  'mod-dependency-missing': {
    title: '「{mod}」缺少必要的搭配項目',
    what: '「{mod}」需要「{dependency}」才能運作，但目前沒有安裝。',
    next: '到「模組」安裝「{dependency}」，或先停用「{mod}」再啟動。',
  },
  'mod-incompatible': {
    title: '「{mod}」與「{dependency}」不相容',
    what: '「{mod}」不支援目前的「{dependency}」版本，或兩者不能一起使用。',
    next: '到「模組」把「{mod}」更新成支援的版本。沒有合適的版本就先停用它。',
  },
  'mod-duplicate': {
    title: '「{mod}」重複安裝',
    what: '模組資料夾裡有兩個以上的「{mod}」，伺服器不知道該用哪一個。',
    next: '到「模組」留下最新的一個，把其他的移除。',
  },
  'mod-crash': {
    title: '「{mod}」發生錯誤',
    what: '「{mod}」在執行時出錯，連帶讓伺服器停止。',
    next: '到「模組」把「{mod}」更新到最新版。如果還是一樣，先停用它再啟動。',
  },
  'plugin-failed': {
    title: '插件「{plugin}」無法運作',
    what: '插件「{plugin}」載入或執行失敗，很可能是伺服器停止的原因。',
    next: '到「模組」更新「{plugin}」，或先停用它再啟動。',
  },
  'config-invalid': {
    title: '設定檔內容有誤',
    what: '伺服器看不懂「{where}」的內容，所以無法啟動。',
    next: '如果是 server.properties，到「設定」把該項改回預設值。如果是其他設定檔或資料包，改正內容，或先移走它再啟動。',
  },
  'jar-corrupt': {
    title: '程式檔損壞或不見了',
    what: '「{file}」無法讀取，可能是下載不完整、被刪除，或拿錯了檔案。',
    next: '如果是伺服器主程式，重新下載同一個版本的檔案。如果是模組或插件，到「模組」移除後重新安裝。',
  },
  'eula-not-accepted': {
    title: '尚未同意使用條款',
    what: 'Mojang 規定要先同意 Minecraft 使用者授權合約，才能啟動伺服器。',
    next: '閱讀條款並同意後，再啟動一次。',
  },
  'disk-full': {
    title: '磁碟空間不足',
    what: '伺服器所在的磁碟滿了，世界無法存檔。',
    next: '先清出幾 GB 空間再啟動，例如刪掉不需要的舊備份。如果世界有缺損，可以到「世界與備份」還原。',
  },
  watchdog: {
    title: '伺服器卡住太久',
    what: '伺服器有一段時間完全沒有反應，保護機制因此把它停掉。常見原因是大量生物、紅石機關，或模組出錯。',
    next: '再啟動一次看看。如果常常發生，到「設定」調低視野距離與模擬距離，並檢查最近新增的模組。',
  },
  unknown: {
    title: '伺服器意外停止',
    what: '從紀錄裡看不出明確的原因。',
    next: '再啟動一次看看。如果又停止，打開控制台查看停止前的紀錄，或還原最近一份備份。',
  },
};
