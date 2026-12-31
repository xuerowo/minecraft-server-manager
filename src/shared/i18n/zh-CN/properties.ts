import type { Messages } from '../index';

export const properties: Messages['properties'] = {
  groups: {
    gameplay: '玩法',
    world: '世界',
    players: '玩家与权限',
    network: '联机',
    performance: '性能',
    resources: '资源包',
    advanced: '高级',
  },
  options: {
    peaceful: '和平',
    easy: '简单',
    normal: '普通',
    hard: '困难',
    survival: '生存',
    creative: '创造',
    adventure: '冒险',
    spectator: '旁观',
    'world-normal': '默认',
    'world-flat': '超平坦',
    'world-large-biomes': '巨型生物群系',
    'world-amplified': '放大化',
    'compression-deflate': '标准压缩（Deflate）',
    'compression-lz4': '快速压缩（LZ4）',
    'compression-none': '不压缩',
  },
  items: {
    gamemode: {
      label: '默认游戏模式',
      help: '新玩家第一次进入时的模式。已经玩过的玩家会保持原来的模式。',
    },
    difficulty: {
      label: '难度',
      help: '影响怪物强度和饥饿。设为和平时不会出现怪物，饥饿值也不会下降。',
    },
    pvp: {
      label: '玩家互相伤害',
      help: '关闭后，玩家之间无法直接打伤对方。',
    },
    'allow-flight': {
      label: '允许飞行',
      help: '关闭时，生存玩家浮空太久会被踢出。装了飞行类模组，或常因延迟被误踢时再开启。',
    },
    'force-gamemode': {
      label: '每次进入都套用默认模式',
      help: '开启后，玩家每次进入都会切回默认游戏模式。',
    },
    'enable-command-block': {
      label: '命令方块',
      help: '开启后命令方块才会工作。冒险地图和小游戏地图通常需要开启。',
    },
    'allow-nether': {
      label: '下界',
      help: '关闭后，玩家无法通过传送门前往下界。',
    },
    'spawn-monsters': {
      label: '生成怪物',
      help: '关闭后，僵尸、骷髅等怪物不会自然出现。',
    },
    'spawn-animals': {
      label: '生成动物',
      help: '关闭后，牛、羊等动物不会自然出现。',
    },
    'spawn-npcs': {
      label: '生成村民',
      help: '关闭后，村民不会自然出现。',
    },
    'announce-player-achievements': {
      label: '公告玩家成就',
      help: '玩家达成成就时，在聊天栏告诉所有人。',
    },
    'level-seed': {
      label: '世界种子',
      help: '决定地形样貌。相同版本用相同种子会生成相同地形，留空则随机。',
    },
    'level-type': {
      label: '世界类型',
      help: '决定新世界的地形样式，例如默认或超平坦。',
    },
    hardcore: {
      label: '极限模式',
      help: '死亡后不能重生，只能旁观，难度也会锁定为困难。',
    },
    'spawn-protection': {
      label: '出生点保护范围',
      help: '只有管理员能在世界出生点周围这么多格内建造或破坏。0 表示不保护。没有任何管理员时不会生效。',
    },
    'level-name': {
      label: '世界文件夹名称',
      help: '服务器要打开哪个世界文件夹。改成不存在的名称会生成一个新世界，原来的世界仍会保留。',
    },
    'generate-structures': {
      label: '生成结构',
      help: '关闭后，新世界不会有村庄、神殿等建筑。',
    },
    'generator-settings': {
      label: '世界生成器设置',
      help: '自定义超平坦等世界的细节，需填写 JSON。填错会导致服务器无法启动，不确定就保留默认。',
    },
    'max-world-size': {
      label: '世界边界上限',
      help: '世界边界最远能离中心多少格。一般无需更改。',
    },
    'max-build-height': {
      label: '最高建筑高度',
      help: '玩家最高能建到第几格。',
    },
    'initial-enabled-packs': {
      label: '创建时启用的数据包',
      help: '创建世界时要启用的数据包，用逗号分隔。',
    },
    'initial-disabled-packs': {
      label: '创建时停用的数据包',
      help: '创建世界时不要自动启用的数据包，用逗号分隔。',
    },
    'max-players': {
      label: '人数上限',
      help: '最多几人能同时在线。人数越多，需要的内存和上行带宽越多。',
    },
    'white-list': {
      label: '白名单',
      help: '开启后，只有名单上的玩家能进入。和朋友玩时建议开启。',
    },
    'online-mode': {
      label: '正版验证',
      help: '开启时只有正版玩家能进入。关闭后任何人都能冒用别人的名字，包括管理员。切换后玩家可能会变成新角色，物品看起来像丢失了。',
    },
    'enforce-whitelist': {
      label: '踢出不在白名单的人',
      help: '白名单更新时，把已在线但不在名单里的玩家踢出。',
    },
    'player-idle-timeout': {
      label: '挂机踢出时间（分钟）',
      help: '玩家多久没有操作就踢出。0 表示不踢。',
    },
    'op-permission-level': {
      label: '管理员权限等级',
      help: '添加管理员时给予的等级。1 可无视出生点保护，2 可用大部分作弊命令，3 可踢人和封禁，4 可关闭服务器。',
    },
    'function-permission-level': {
      label: '函数权限等级',
      help: '数据包里的函数能使用哪个等级的命令。一般保留 2。',
    },
    'enforce-secure-profile': {
      label: '要求聊天签名',
      help: '开启时，没有 Mojang 签名密钥的玩家无法进入。部分第三方启动器的玩家会因此被挡住。',
    },
    'previews-chat': {
      label: '聊天预览',
      help: '玩家发送消息前，先显示服务器处理后的样子。',
    },
    'hide-online-players': {
      label: '隐藏在线名单',
      help: '在多人游戏列表里，不显示当前有哪些玩家在线。',
    },
    'prevent-proxy-connections': {
      label: '阻止代理连接',
      help: '玩家登录 Mojang 和连接服务器的网络不同时就拒绝。可能误挡正常使用 VPN 的玩家。',
    },
    'chat-spam-threshold-seconds': {
      label: '聊天刷屏阈值（秒）',
      help: '玩家短时间发送太多消息会被踢出，数字越大越宽松。0 表示不踢。',
    },
    'command-spam-threshold-seconds': {
      label: '命令刷屏阈值（秒）',
      help: '玩家短时间使用太多命令会被踢出，数字越大越宽松。0 表示不踢。',
    },
    'broadcast-console-to-ops': {
      label: '让管理员看到控制台命令结果',
      help: '在控制台执行命令时，把结果也发给在线的管理员。',
    },
    'broadcast-rcon-to-ops': {
      label: '让管理员看到 RCON 命令结果',
      help: '通过 RCON 执行命令时，把结果也发给在线的管理员。',
    },
    'enable-code-of-conduct': {
      label: '显示行为准则',
      help: '玩家进入前先显示行为准则。内容放在服务器的 codeofconduct 文件夹，每种语言一个文本文件。',
    },
    motd: {
      label: '服务器简介',
      help: '显示在多人游戏列表里，服务器名称下方的文字。',
    },
    'server-port': {
      label: '端口',
      help: '玩家连接用的号码。同一台电脑上每台服务器都要不同。改了之后，路由器的转发设置和发给朋友的地址也要一起改。',
    },
    'server-ip': {
      label: '绑定的 IP 地址',
      help: '只从电脑的某个网络地址接受连接。一般请留空，填错会导致服务器无法启动。',
    },
    'enable-status': {
      label: '在列表显示为在线',
      help: '关闭后，多人游戏列表会显示离线，但知道地址的人仍能进入。',
    },
    'enable-legacy-status': {
      label: '响应旧版的状态查询',
      help: '让 1.7 以前的游戏也能在列表看到服务器在线。',
    },
    'accepts-transfers': {
      label: '接受其他服务器转来的玩家',
      help: '允许别的服务器用转移命令把玩家送过来。',
    },
    'allowed-connection-ids': {
      label: '允许的连接代号',
      help: '只接受地址中 @ 前面是这些代号的连接，用逗号分隔。留空表示不限制。',
    },
    'log-ips': {
      label: '记录玩家 IP',
      help: '关闭后，服务器日志不会写下玩家的 IP 地址。',
    },
    'rate-limit': {
      label: '每秒数据包上限',
      help: '玩家每秒发送的数据包超过这个数量就踢出。0 表示不限制。',
    },
    'network-compression-threshold': {
      label: '网络压缩阈值（字节）',
      help: '数据大于这个大小才压缩。数字越小越省带宽，但处理器负担更大。-1 表示完全不压缩。',
    },
    'key-rotation-period-seconds': {
      label: '密钥更换间隔（秒）',
      help: '服务器多久更换一次连接密钥。0 表示每次连接都用新的。',
    },
    'view-distance': {
      label: '视距（区块）',
      help: '玩家最远能看到多少区块。调高看得更远，但很吃内存和网络。觉得卡时先调低这项。',
    },
    'simulation-distance': {
      label: '模拟距离（区块）',
      help: '离玩家多远的生物、作物和机关还会运作。调低能明显减轻处理器负担。',
    },
    'pause-when-empty-seconds': {
      label: '无人时暂停（秒）',
      help: '所有人离开多久后暂停世界，节省电脑资源。暂停时作物不会生长。-1 表示不暂停。',
    },
    'entity-broadcast-range-percentage': {
      label: '生物显示距离（%）',
      help: '玩家能从多远看到生物和其他玩家。调低可以减少网络用量。',
    },
    'max-tick-time': {
      label: '卡住多久就强制停止（毫秒）',
      help: '服务器单次运算超过这个时间就自动停止，避免一直卡死。-1 表示不检查。',
    },
    'sync-chunk-writes': {
      label: '同步写入世界',
      help: '开启时存档较慢，但断电时更不容易损坏。建议保持开启。',
    },
    'region-file-compression': {
      label: '世界存档压缩方式',
      help: '只影响之后写入的数据。LZ4 更快但文件更大，不压缩最占空间。',
    },
    'max-chained-neighbor-updates': {
      label: '连锁更新上限',
      help: '一次方块变化最多牵动多少次更新，用来防止崩服机关。负数表示不限制。',
    },
    'use-native-transport': {
      label: 'Linux 网络加速',
      help: '只对 Linux 有效，在 Windows 上开或关都一样。',
    },
    'resource-pack': {
      label: '资源包网址',
      help: '玩家进入时提示下载的资源包。要填能直接下载 ZIP 文件的网址。',
    },
    'require-resource-pack': {
      label: '强制使用资源包',
      help: '开启后，拒绝下载资源包的玩家无法进入。',
    },
    'resource-pack-prompt': {
      label: '资源包提示消息',
      help: '询问玩家是否下载时显示的文字，格式是 JSON 文本组件。',
    },
    'resource-pack-sha1': {
      label: '资源包校验码（SHA-1）',
      help: '用来确认下载的文件正确。更换资源包时要一起更新，否则玩家可能会用到旧的。',
    },
    'resource-pack-hash': {
      label: '资源包校验码',
      help: '用来确认下载的文件正确。更换资源包时要一起更新。',
    },
    'resource-pack-id': {
      label: '资源包标识（UUID）',
      help: '用来区分不同的资源包。留空会自动生成。',
    },
    'enable-rcon': {
      label: '远程控制台（RCON）',
      help: '让其他工具从网络执行服务器命令。内容没有加密，请设置强密码，也不要对外开放。',
    },
    'rcon-port': {
      label: 'RCON 端口',
      help: '远程控制台使用的端口，不能和其他服务器重复。',
    },
    'rcon-password': {
      label: 'RCON 密码',
      help: '远程控制台的密码。留空时 RCON 不会启动。',
    },
    'enable-query': {
      label: '状态查询（Query）',
      help: '让监测网站或工具查询人数、名单等信息。一般不需要开启。',
    },
    'query-port': {
      label: '查询端口',
      help: '状态查询使用的 UDP 端口。',
    },
    'management-server-enabled': {
      label: '管理接口',
      help: '开启官方的管理接口，让外部工具控制服务器。没有使用这类工具就不用开启。',
    },
    'management-server-host': {
      label: '管理接口地址',
      help: '管理接口接受连接的地址。localhost 表示只有这台电脑能连。',
    },
    'management-server-port': {
      label: '管理接口端口',
      help: '0 表示每次启动自动选一个。',
    },
    'management-server-secret': {
      label: '管理接口密钥',
      help: '外部工具连接用的密钥，由 40 个英文字母或数字组成。留空会自动生成。',
    },
    'management-server-allowed-origins': {
      label: '管理接口允许的网页来源',
      help: '哪些网页可以连接管理接口，用逗号分隔。',
    },
    'management-server-tls-enabled': {
      label: '管理接口加密',
      help: '用 TLS 加密管理接口的连接。开启时必须提供证书文件。',
    },
    'management-server-tls-keystore': {
      label: '管理接口证书文件',
      help: 'TLS 证书文件（PKCS12 格式）的路径。',
    },
    'management-server-tls-keystore-password': {
      label: '管理接口证书密码',
      help: '打开证书文件需要的密码。',
    },
    'status-heartbeat-interval': {
      label: '管理接口状态通知间隔（秒）',
      help: '每隔多久向外部工具报告一次状态。0 表示不报告。',
    },
    'status-contact-details': {
      label: '服主联系方式',
      help: '附在服务器状态里的联系信息，任何查询状态的人都可能取得。游戏画面不会显示。',
    },
    'bug-report-link': {
      label: '问题反馈网址',
      help: '玩家在断线画面和暂停菜单里会看到的反馈链接。留空就不显示。',
    },
    'enable-jmx-monitoring': {
      label: 'JMX 性能监测',
      help: '让 Java 监测工具读取服务器的运算时间。',
    },
    'text-filtering-config': {
      label: '聊天过滤设置',
      help: '官方 Realms 内部使用的功能，一般请留空。',
    },
    'text-filtering-version': {
      label: '聊天过滤设置版本',
      help: '聊天过滤设置的格式版本，一般保留 0。',
    },
    'snooper-enabled': {
      label: '发送使用统计',
      help: '定期把匿名的使用数据发给 Mojang。',
    },
  },
};
