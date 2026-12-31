import type { Messages } from '../index';

export const network: Messages['network'] = {
  address: {
    failed: '上次测试连不到这个地址，先不要传给朋友。',
    lan: '和你用同一个 Wi-Fi 或同一台路由器的人，用这个地址。',
    vpn: '和你在同一个 {name} 网络里的朋友，用这个地址。',
    public: '在其他地方的朋友，用这个地址。',
  },
  verdict: {
    reachable: {
      title: '朋友可以连进来',
      what: '刚才从互联网连接你的服务器，成功了。',
      next: '把公网地址发给朋友，在 Minecraft 的“多人游戏”里添加服务器就能玩。',
    },
    'not-running': {
      title: '服务器还没准备好',
      what: '端口 {port} 上还没有服务器在等待连接。',
      next: '先启动服务器，等状态变成运行中再检测一次。',
    },
    'port-closed': {
      title: '卡在你的路由器',
      what: '外面的连接到了路由器就停住了，没有转发到这台电脑的端口 {port}。',
      next: '先打开“自动开放端口”。如果打不开，去路由器的管理页面把 TCP {port} 转发到这台电脑，或者改用 playit.gg。',
    },
    cgnat: {
      title: '卡在宽带运营商',
      what: '运营商让多户人家共用同一个公网地址，外面的连接到不了你家，改路由器设置也没用。',
      next: '打电话向运营商申请独立的公网 IP，或者改用 playit.gg，不用动网络设置。',
    },
    'double-nat': {
      title: '卡在第二台路由器',
      what: '你的路由器前面还有一台路由器或光猫，连接被前面那台拦住了。',
      next: '把前面那台改成桥接模式，或者在那台上也把 TCP {port} 转发给你的路由器。如果那台不归你管，就改用 playit.gg。',
    },
    firewall: {
      title: '卡在这台电脑的防火墙',
      what: 'Windows 防火墙没有允许 Java 接受外面的连接。',
      next: '打开“Windows 安全中心”，进入“防火墙和网络保护”，点击“允许应用通过防火墙”，把 Java 的“专用”和“公用”都勾上，再检测一次。',
    },
    'check-unavailable': {
      title: '现在没法从外面测试',
      what: '可能是网络断开、测试服务没有响应、这台电脑开着 VPN，或者这台服务器关闭了状态响应（enable-status）。',
      next: '先确认网络正常并关掉 VPN，过几分钟再试。也可以直接让朋友连一下试试。',
    },
    unknown: {
      title: '外面还是连不进来',
      what: '路由器和 Windows 防火墙看起来都没问题，但从外面测试仍然失败。',
      next: '看看杀毒软件有没有自带防火墙，并允许 Java 联网。还是不行的话，可能是运营商拦截了，改用 playit.gg 最快。',
    },
  },
  mapping: {
    off: {
      title: '未开放',
      what: '路由器目前没有把端口 {port} 转发到这台电脑。',
      next: '想让其他地方的朋友连进来，就把它打开。只有同一个网络里的人要玩，可以不开。',
    },
    opening: {
      title: '正在开放',
      what: '正在请求路由器开放端口 {port}。',
      next: '一般几秒钟就好，请稍等。',
    },
    open: {
      title: '已开放',
      what: '路由器会把端口 {port} 的连接转发到这台电脑。',
      next: '检测一下朋友能不能连进来。服务器停止后，由本程序开放的端口会自动关闭。',
    },
    'no-router': {
      title: '路由器没有响应',
      what: '找不到支持自动开放端口的路由器，通常是路由器的 UPnP 功能没打开。',
      next: '去路由器的管理页面打开 UPnP 再试一次。找不到这个选项的话，手动把 TCP {port} 转发到这台电脑，或者改用 playit.gg。',
    },
    refused: {
      title: '路由器拒绝了',
      what: '路由器有响应，但不同意开放端口 {port}。',
      next: '看看路由器管理页面是不是禁止了 UPnP 修改设置，或者手动把 TCP {port} 转发到这台电脑。',
    },
    conflict: {
      title: '端口被占用了',
      what: '路由器上的端口 {port} 已经被另一台设备或另一个程序使用，本程序不会去动它。',
      next: '给这台服务器换一个端口，例如 25566，再试一次。',
    },
  },
  consent: {
    check: {
      title: '从外面测试连接',
      body: '你的公网 IP 地址和端口会发送给 mcstatus.io，必要时也会发送给 mcsrvstat.us，由它们尝试连接你的服务器。查询公网 IP 时会用到 icanhazip.com、ipify.org 或 Amazon 的服务。不会发送世界内容或玩家数据。',
      accept: '同意并测试',
    },
    openPort: {
      title: '让路由器开放端口',
      body: '开放后，互联网上的任何人都能尝试连接这台服务器。服务器停止时会自动关闭。',
      accept: '同意并开放',
    },
  },
  blocked: {
    title: 'Windows 挡住了朋友的连接',
    body: '如果 Windows 正在问要不要让 Java 联网，按“允许”。没看到的话，打开防火墙设置，按“更改设置”，把 Java 的“专用”和“公用”都打勾。',
    action: '打开防火墙设置',
  },
  reminder: {
    whitelist: '白名单没有打开，知道地址的人都能加入。建议先把朋友加进白名单再开放。',
    offlineMode:
      '这台服务器没有验证正版账号，别人可以冒用任何名字，包括管理员。开放给外面的人之前，请先打开正版验证。',
  },
  tunnel: {
    title: '用 playit.gg 让朋友连进来',
    what: 'playit.gg 是第三方提供的免费服务，会给你一个地址，朋友通过它连到你的电脑。不用设置路由器，朋友也看不到你家的 IP。',
    status: {
      missing: '这台电脑还没安装 playit。',
      stopped: 'playit 已安装，但没有在运行。请从开始菜单打开它。',
      running: 'playit 正在运行。',
    },
    steps: {
      install: {
        title: '下载并安装',
        body: '去 playit.gg 官网下载 Windows 版，然后安装。',
        action: '打开下载页',
      },
      login: {
        title: '登录并关联这台电脑',
        body: '打开 playit，按它显示的链接在浏览器里登录或注册，把这台电脑添加到你的账号。',
      },
      create: {
        title: '创建隧道',
        body: '在 playit 网站的 Tunnels 页面选择这台电脑，游戏选 Minecraft Java，端口填 {port}，再点 Create tunnel。',
        action: '打开 Tunnels 页面',
      },
      paste: {
        title: '把地址粘贴回来',
        body: '点 Copy address 复制地址，粘贴到下面。本程序会试着连一次，确认朋友真的能连上。',
        placeholder: '例如 example.joinmc.link',
      },
    },
    works: '这个地址能连上，可以发给朋友了。',
    fails: '这个地址还连不上。请确认服务器和 playit 都在运行，而且隧道的端口是 {port}。',
    keepRunning: '朋友在玩的时候，playit 和服务器都要开着。',
  },
  errors: {
    'port-not-closed':
      '没法确认路由器已关闭端口 {port}。请确认路由器开着并再试一次，或者去路由器的管理页面删除名称为 Worldstead 的规则。',
    'join-address-invalid':
      '“{address}”不像是服务器地址。请直接粘贴 playit 给的地址，例如 example.joinmc.link。',
  },
};
