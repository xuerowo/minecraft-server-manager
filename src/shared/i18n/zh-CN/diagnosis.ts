import type { Messages } from '../index';

export const diagnosis: Messages['diagnosis'] = {
  'out-of-memory': {
    title: '内存不够用',
    what: '服务器用完了分配的 {memory} 内存，因此停止运行。',
    next: '到“设置”把内存上限调高 1 到 2 GB 再启动。如果已经很高，试着调低视距，或减少模组。',
  },
  'not-enough-system-memory': {
    title: '电脑内存不够分配',
    what: '这台电脑目前腾不出 {memory} 给服务器，所以无法启动。',
    next: '先关掉其他占内存的程序再试一次，或到“设置”把内存调低。',
  },
  'port-in-use': {
    title: '端口 {port} 已被占用',
    what: '另一个程序正在使用端口 {port}，通常是另一台服务器还开着。',
    next: '先停止另一台服务器，或到“设置”换一个端口再启动。',
  },
  'java-too-old': {
    title: 'Java 版本太旧',
    what: '这台服务器需要 Java {required} 或更高版本。',
    next: '到“设置”把 Java 改成自动，程序会下载合适的版本，不会影响电脑原有的 Java。',
  },
  'java-too-new': {
    title: 'Java 版本太新',
    what: '这台服务器不支持当前的 Java，需要用 Java {required} 才能启动。',
    next: '到“设置”把 Java 改成自动，程序会下载合适的版本，不会影响电脑原有的 Java。',
  },
  'java-args-invalid': {
    title: 'Java 参数有误',
    what: 'Java 无法识别“{argument}”这个参数，或它与其他设置冲突。',
    next: '到“设置”的 Java 参数里把它删掉或改正。如果不确定，清空整栏即可恢复默认。',
  },
  'java-missing': {
    title: '找不到可用的 Java',
    what: '指定的 Java 不存在，或已经无法运行。',
    next: '到“设置”把 Java 改成自动，程序会下载合适的版本。',
  },
  'world-newer': {
    title: '世界版本比服务器新',
    what: '这个世界用较新的 Minecraft 打开过，旧版服务器无法读取。强行打开会损坏世界，请不要反复尝试。',
    next: '把服务器升级到世界的版本，或到“世界与备份”还原旧版时的备份。',
  },
  'world-locked': {
    title: '世界正被另一个程序使用',
    what: '同一个世界已经被另一台服务器或程序打开，为避免存档损坏，这次没有启动。',
    next: '关掉正在使用这个世界的服务器或游戏再试。如果都关了仍是这样，重启电脑即可解除。',
  },
  'world-corrupt': {
    title: '世界存档损坏',
    what: '服务器读不到这个世界的主要数据，文件可能在崩溃或断电时损坏了。',
    next: '到“世界与备份”还原最近一份正常的备份。还原前程序会先保留当前的文件。',
  },
  'mod-dependency-missing': {
    title: '“{mod}”缺少必需的前置',
    what: '“{mod}”需要“{dependency}”才能运行，但目前没有安装。',
    next: '到“模组”安装“{dependency}”，或先停用“{mod}”再启动。',
  },
  'mod-incompatible': {
    title: '“{mod}”与“{dependency}”不兼容',
    what: '“{mod}”不支持当前的“{dependency}”版本，或两者不能同时使用。',
    next: '到“模组”把“{mod}”更新为支持的版本。没有合适的版本就先停用它。',
  },
  'mod-duplicate': {
    title: '“{mod}”重复安装',
    what: '模组文件夹里有两个以上的“{mod}”，服务器不知道该用哪一个。',
    next: '到“模组”保留最新的一个，移除其他的。',
  },
  'mod-crash': {
    title: '“{mod}”发生错误',
    what: '“{mod}”运行时出错，导致服务器停止。',
    next: '到“模组”把“{mod}”更新到最新版。如果仍然如此，先停用它再启动。',
  },
  'plugin-failed': {
    title: '插件“{plugin}”无法运行',
    what: '插件“{plugin}”加载或运行失败，很可能是服务器停止的原因。',
    next: '到“模组”更新“{plugin}”，或先停用它再启动。',
  },
  'config-invalid': {
    title: '配置文件内容有误',
    what: '服务器无法识别“{where}”的内容，所以无法启动。',
    next: '如果是 server.properties，到“设置”把该项改回默认值。如果是其他配置文件或数据包，改正内容，或先移走它再启动。',
  },
  'jar-corrupt': {
    title: '程序文件损坏或丢失',
    what: '“{file}”无法读取，可能是下载不完整、被删除，或用错了文件。',
    next: '如果是服务器主程序，重新下载同一版本的文件。如果是模组或插件，到“模组”移除后重新安装。',
  },
  'eula-not-accepted': {
    title: '尚未同意使用条款',
    what: 'Mojang 规定要先同意 Minecraft 最终用户许可协议，才能启动服务器。',
    next: '阅读条款并同意后，再启动一次。',
  },
  'disk-full': {
    title: '磁盘空间不足',
    what: '服务器所在的磁盘满了，世界无法保存。',
    next: '先清理出几 GB 空间再启动，例如删掉不需要的旧备份。如果世界有缺损，可以到“世界与备份”还原。',
  },
  watchdog: {
    title: '服务器卡死太久',
    what: '服务器有一段时间完全没有响应，保护机制因此将它停止。常见原因是大量生物、红石机关，或模组出错。',
    next: '再启动一次看看。如果经常发生，到“设置”调低视距与模拟距离，并检查最近新增的模组。',
  },
  unknown: {
    title: '服务器意外停止',
    what: '从日志里看不出明确的原因。',
    next: '再启动一次看看。如果又停止，打开控制台查看停止前的日志，或还原最近一份备份。',
  },
};
