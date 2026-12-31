export const mods = {
  problem: {
    'wrong-version': '不支援這台伺服器的 Minecraft 版本',
    'missing-dependency': '缺少需要的項目：{missing}',
    unreadable: '檔案損壞，或不適用這種伺服器',
  },
  blocker: {
    'no-version': '沒有支援這台伺服器的版本',
    'no-version-dependency': '{with} 需要它，但沒有支援這台伺服器的版本',
    'client-only': '只能裝在玩家的電腦上',
    incompatible: '不能和 {with} 一起使用',
  },
  errors: {
    'mod-not-found': '找不到「{name}」。它可能已被移除或改名，請重新整理清單後再試。',
    'mod-plan-blocked': '這些項目裝不了：{names}。請取消選取後再安裝其他項目。',
    'mod-unreadable': '下載的「{name}」不適用這種伺服器，原本的檔案沒有變動。請改裝其他項目。',
    'mod-wrong-version':
      '「{name}」不支援 Minecraft {version}，原本的檔案沒有變動。請改用其他版本或項目。',
    'mod-dependency-missing':
      '「{name}」還需要 {missing}，原本的檔案沒有變動。請先安裝或更新這些項目。',
    'mod-incompatible':
      '「{name}」和「{other}」不能一起使用，原本的檔案沒有變動。請先停用或更新其中一個。',
    'mod-duplicate': '「{name}」已經有一份：{file}。請先移除舊的那份再試。',
    'mod-needed-by': '{dependents} 需要「{name}」。拿掉後可能無法啟動，請一併處理這些項目。',
    'mod-restore-pending':
      '更換檔案時中斷，舊檔也還沒放回去。請先停止伺服器，再重新整理清單，程式會自動復原。',
    'mod-client-none': '朋友不用另外安裝任何東西，用原版遊戲就能加入。',
    'mod-client-unresolved':
      '無法確認朋友是否要安裝這些項目：{names}。請到它們的下載頁面查看說明。',
  },
};
