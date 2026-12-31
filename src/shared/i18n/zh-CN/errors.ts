import type { Messages } from '../index';

export const errors: Messages['errors'] = {
  unexpected: '发生没预料到的问题，可以再试一次。详细内容在“应用设置”的日志里：{detail}',
  cancelled: '已取消。',
  offline: '连不上 {host}。检查网络后再试一次。',
  'http-status': '{host} 暂时无法提供数据（{status}）。过一会儿再试。',
  'download-corrupt': '下载的文件不完整，已经丢弃。请再试一次。',
  'disk-full': '硬盘空间不够。清出一些空间后再试，原本的文件没有被改动。',
  'file-locked': '“{file}”正被其他程序使用。关闭那个程序后再试。',
  'permission-denied': 'Windows 不让程序写入这个位置。{file}',
  'server-not-found': '找不到这台服务器，文件夹可能被移走了。',
  'server-running': '服务器还在运行。先停止它再做这件事。',
  'server-not-running': '服务器没有在运行。',
  'server-busy': '这台服务器正在处理别的工作，等它完成再试。',
  'servers-active': '还有服务器在运行。先全部停止，才能更换文件夹。',
  'name-invalid': '“{name}”不能用作名称。不要用 \\ / : * ? " < > |，也不要以句点结尾。',
  'name-taken': '已经有“{name}”了，换一个名称。',
  'eula-required': '要先同意 Minecraft EULA 才能启动。',
  'port-in-use': '端口 {port} 正被其他程序使用。关闭那个程序，或在设置换一个端口。',
  'port-shared': '“{owner}”正在使用端口 {port}。先停止它，或在设置换一个端口。',
  'jar-missing': '文件夹里找不到服务器的 jar 文件。',
  'version-unavailable': '这个版本目前无法下载（{version}）。',
  'java-unavailable':
    '没有适合这台服务器的 Java，也无法自动下载。到设置的“启动与 Java”选择电脑上的 java.exe。',
  'java-download-failed': '下载 Java {major} 失败。检查网络后再试一次。',
  'start-timeout': '服务器太久没有准备好。打开控制台看看它停在哪里。',
  'launch-script-invalid':
    '看不懂 {file} 里的这段内容：{detail}。到设置的“启动与 Java”点“重建启动设置”。',
  'memory-invalid': '内存设置不正确。最小值不能大于最大值，也不能超过电脑的内存。',
  'world-not-found': '找不到世界“{name}”。',
  'world-newer-than-server':
    '这个世界是用较新的版本（{world}）存档的，用 {server} 打开会损坏地图，所以没有启动。把服务器换成相同或更新的版本就能玩。',
  'downgrade-refused': '不能从 {from} 换回较旧的 {to}，旧版本会弄坏世界。',
  'kind-change-refused': '不能直接把 {from} 换成 {to}。',
  'trash-failed': '无法移到回收站，文件可能正被使用。没有删除任何东西。',
  'trial-run-failed': '新版本试跑没有成功，已经换回原本的版本，世界没有改变。原因：{cause}',
  'mods-unsupported': '这种服务器不能安装模组或插件。',
  'world-in-use': '“{name}”是目前使用中的世界，不能删除。',
  'archive-unsafe': '这个压缩包里有不安全或 Windows 不能用的文件名（{file}），所以没有解开。',
  'archive-too-large': '里面的文件太多或太大，超过程序能处理的范围，所以没有使用它。',
  'archive-no-world': '这里面没有 Minecraft Java 版的世界。世界文件夹里应该有 level.dat。',
  'archive-corrupt': '压缩包损坏，无法解开。重新下载一次再试。',
  'backup-incomplete': '有文件没有备份成功，所以这份备份已经丢弃。原本的世界没有改变。',
  'backup-not-found': '找不到这份备份，它可能已经被移走。',
  'backup-corrupt': '这份备份损坏，不能用来还原。选另一份试试。',
  'restore-rolled-back': '还原没有完成，已经回到还原前的样子。',
  'restore-would-overwrite':
    '还原会覆盖另一个世界“{name}”，所以没有动手。先把那个世界的文件夹移到别处再还原。',
  'restore-unprotected': '现有的“{file}”没有备份到，所以没有还原。原本的文件都没有改变。',
  'save-timeout': '服务器太久没有回报存档完成，所以取消这次备份。',
  'property-invalid': '“{value}”不能用在 {key}。',
  'player-not-found': '找不到叫“{name}”的 Minecraft 账号。检查拼写。',
  'player-lookup-failed': '现在连不上 Mojang，查不到“{name}”。过一会儿再试。',
  'player-not-joined':
    '“{name}”最近没有进来过，而这台服务器没有验证正版账号，现在设置会设到别人身上。等他进来后再设置，或先停止服务器再改。',
  'player-change-unconfirmed':
    '服务器没有应用“{name}”的更改。打开控制台看它怎么回应，再试一次，或先停止服务器再改。',
  'whitelist-incomplete':
    '这些玩家加不进白名单：{names}。怕他们进不来，所以白名单还没打开；另外 {count} 位已经加入。可以再试一次，或直接打开“只让白名单的人进来”。',
  'whitelist-not-switched':
    '服务器没有切换白名单。打开控制台看它怎么回应，再试一次，或先停止服务器再改。',
  'ip-invalid': '“{ip}”不是正确的 IP 地址。请填像 203.0.113.7 这样的四组数字。',
  'list-corrupt':
    '{file} 的内容损坏，为了不弄丢名单，没有改动它。从备份还原玩家名单，或手动修正文件。',
  'directory-unavailable': '打不开这个文件夹：{path}',
  'world-name-unsafe':
    '世界文件夹名称“{name}”不能用。到设置的 level-name 改成普通的文件夹名称，不要含斜线，也不要用 mods、plugins 这类已有文件夹。',
  'running-elsewhere':
    '这台服务器正在程序外面运行，例如直接双击了 start.bat。先在那个窗口输入 stop，等它关闭再试。',
  'swap-incomplete':
    '更换文件时被中断，原来的文件还完整保留在 {folder}。关闭使用这台服务器文件的程序后再点一次启动，就会自动放回去。',
  'swap-record-damaged':
    '上次更换文件的记录损坏，为了安全没有更动任何东西。原来的文件可能在 {folder} 里 old- 开头的文件夹。',
  'backup-interrupted': '备份途中服务器停止了，这份备份不完整，已经丢弃。停止后再备份一次。',
  'backups-inside-servers':
    '备份不能放在服务器文件夹里面，否则删除服务器时会一起不见。选另一个文件夹。',
  'inside-program': '这是程序自己的安装文件夹，更新或卸载时会动到它。请选另一个文件夹。',
};
