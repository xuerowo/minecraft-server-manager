export const network = {
  address: {
    failed: '上次測試連不到這個位址，先不要傳給朋友。',
    lan: '跟你用同一個 Wi-Fi 或同一台路由器的人，用這個位址。',
    vpn: '跟你在同一個 {name} 網路裡的朋友，用這個位址。',
    public: '在其他地方的朋友，用這個位址。',
  },
  verdict: {
    reachable: {
      title: '朋友連得進來',
      what: '剛才從網際網路連到你的伺服器，成功了。',
      next: '把外網位址傳給朋友，在 Minecraft 的「多人遊戲」裡新增伺服器就能玩。',
    },
    'not-running': {
      title: '伺服器還沒準備好',
      what: '連接埠 {port} 上還沒有伺服器在等人連線。',
      next: '先啟動伺服器，等狀態變成執行中再檢查一次。',
    },
    'port-closed': {
      title: '卡在你的路由器',
      what: '外面的連線到了路由器就停住，沒有轉到這台電腦的連接埠 {port}。',
      next: '先打開「自動開啟連接埠」。如果開不了，到路由器的設定頁把 TCP {port} 轉到這台電腦，或改用 playit.gg。',
    },
    cgnat: {
      title: '卡在網路業者',
      what: '業者讓好幾戶共用同一個對外位址，外面的連線到不了你家，調整路由器也沒有用。',
      next: '打電話請業者給你一個固定或獨立的公開 IP，或改用 playit.gg，不必動到網路設定。',
    },
    'double-nat': {
      title: '卡在第二台路由器',
      what: '你的路由器前面還有一台路由器或數據機，連線被前面那台擋下。',
      next: '把前面那台改成橋接模式，或在那台也把 TCP {port} 轉給你的路由器。如果那台不歸你管，改用 playit.gg。',
    },
    firewall: {
      title: '卡在這台電腦的防火牆',
      what: 'Windows 防火牆沒有讓 Java 接受外面的連線。',
      next: '打開「Windows 安全性」，進入「防火牆與網路保護」，點「允許應用程式通過防火牆」，把 Java 的「私人」和「公用」都勾起來，再檢查一次。',
    },
    'check-unavailable': {
      title: '現在沒辦法從外面測試',
      what: '可能是網路斷線、測試服務沒有回應、這台電腦開著 VPN，或這台伺服器關掉了狀態回應（enable-status）。',
      next: '先確認網路正常並關掉 VPN，幾分鐘後再試。也可以直接請朋友連連看。',
    },
    unknown: {
      title: '外面還是連不進來',
      what: '路由器和 Windows 防火牆看起來都沒問題，但從外面測試仍然失敗。',
      next: '看看防毒軟體是不是有自己的防火牆，並允許 Java 連線。還是不行的話，可能是業者擋下了，改用 playit.gg 最快。',
    },
  },
  mapping: {
    off: {
      title: '沒有開啟',
      what: '路由器目前沒有把連接埠 {port} 轉到這台電腦。',
      next: '想讓其他地方的朋友連進來，就把它打開。只有同一個網路的人要玩，可以不用開。',
    },
    opening: {
      title: '正在開啟',
      what: '正在請路由器開啟連接埠 {port}。',
      next: '通常幾秒內就會完成，請稍等。',
    },
    open: {
      title: '已開啟',
      what: '路由器會把連接埠 {port} 的連線轉到這台電腦。',
      next: '檢查一次朋友能不能連進來。伺服器停止後，由本程式開啟的連接埠會自動關閉。',
    },
    'no-router': {
      title: '路由器沒有回應',
      what: '找不到支援自動開啟連接埠的路由器，通常是路由器的 UPnP 功能關著。',
      next: '到路由器的設定頁打開 UPnP 再試一次。找不到這個選項的話，手動把 TCP {port} 轉到這台電腦，或改用 playit.gg。',
    },
    refused: {
      title: '路由器拒絕了',
      what: '路由器有回應，但不同意開啟連接埠 {port}。',
      next: '看看路由器設定頁有沒有禁止 UPnP 變更設定，或手動把 TCP {port} 轉到這台電腦。',
    },
    conflict: {
      title: '連接埠被占用了',
      what: '路由器上的連接埠 {port} 已經被另一台裝置或另一個程式使用，本程式不會去動它。',
      next: '把這台伺服器改用別的連接埠，例如 25566，再試一次。',
    },
  },
  consent: {
    check: {
      title: '從外面測試連線',
      body: '你的公開 IP 位址和連接埠會傳給 mcstatus.io，必要時也會傳給 mcsrvstat.us，由它們試著連到你的伺服器。查詢公開 IP 時會用到 icanhazip.com、ipify.org 或 Amazon 的服務。不會傳送世界內容或玩家資料。',
      accept: '同意並測試',
    },
    openPort: {
      title: '讓路由器開啟連接埠',
      body: '開啟後，網際網路上的任何人都能試著連到這台伺服器。伺服器停止時會自動關閉。',
      accept: '同意並開啟',
    },
  },
  blocked: {
    title: 'Windows 擋住了朋友的連線',
    body: '如果 Windows 正在問要不要讓 Java 連線，按「允許」。沒看到的話，打開防火牆設定，按「變更設定」，把 Java 的「私人」和「公用」都打勾。',
    action: '打開防火牆設定',
  },
  reminder: {
    whitelist: '白名單沒有開啟，知道位址的人都能加入。建議先把朋友加進白名單再開啟。',
    offlineMode:
      '這台伺服器沒有驗證正版帳號，別人可以冒用任何名字，包括管理員。開給外面的人玩之前，請先打開正版驗證。',
  },
  tunnel: {
    title: '用 playit.gg 讓朋友連進來',
    what: 'playit.gg 是別人提供的免費服務，會給你一個位址，朋友從那裡連到你的電腦。不必設定路由器，朋友也不會看到你家的 IP。',
    status: {
      missing: '這台電腦還沒安裝 playit。',
      stopped: 'playit 已安裝，但沒有在執行。請從開始功能表打開它。',
      running: 'playit 正在執行。',
    },
    steps: {
      install: {
        title: '下載並安裝',
        body: '到 playit.gg 的官方網站下載 Windows 版，然後安裝。',
        action: '打開下載頁',
      },
      login: {
        title: '登入並連結這台電腦',
        body: '打開 playit，照它顯示的連結在瀏覽器登入或註冊，把這台電腦加到你的帳號。',
      },
      create: {
        title: '建立通道',
        body: '在 playit 網站的 Tunnels 頁選這台電腦，遊戲選 Minecraft Java，連接埠填 {port}，再按 Create tunnel。',
        action: '打開 Tunnels 頁',
      },
      paste: {
        title: '把位址貼回來',
        body: '按 Copy address 複製位址，貼到下面。本程式會試著連一次，確認朋友真的連得到。',
        placeholder: '例如 example.joinmc.link',
      },
    },
    works: '這個位址連得到，可以傳給朋友了。',
    fails: '這個位址還連不到。請確認伺服器和 playit 都在執行，而且通道的連接埠是 {port}。',
    keepRunning: '朋友在玩的時候，playit 和伺服器都要開著。',
  },
  errors: {
    'port-not-closed':
      '沒辦法確認路由器已關閉連接埠 {port}。請確認路由器有開機並再試一次，或到路由器的設定頁刪除名稱為 Worldstead 的規則。',
    'join-address-invalid':
      '「{address}」不像是伺服器位址。請直接貼上 playit 給的位址，例如 example.joinmc.link。',
  },
};
