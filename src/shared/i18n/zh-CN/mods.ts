import type { Messages } from '../index';

export const mods: Messages['mods'] = {
  problem: {
    'wrong-version': '不支持这台服务器的 Minecraft 版本',
    'missing-dependency': '缺少前置：{missing}',
    unreadable: '文件损坏，或不适用于这类服务器',
  },
  blocker: {
    'no-version': '没有适配这台服务器的版本',
    'no-version-dependency': '{with} 需要它，但没有适配这台服务器的版本',
    'client-only': '只能装在玩家的电脑上',
    incompatible: '不能和 {with} 同时使用',
  },
  errors: {
    'mod-not-found': '找不到“{name}”。它可能已被删除或改名，请刷新列表后重试。',
    'mod-plan-blocked': '这些项目无法安装：{names}。请取消勾选后再安装其他项目。',
    'mod-unreadable': '下载的“{name}”不适用于这类服务器，原有文件没有变动。请换一个项目安装。',
    'mod-wrong-version':
      '“{name}”不支持 Minecraft {version}，原有文件没有变动。请换用其他版本或项目。',
    'mod-dependency-missing':
      '“{name}”还需要前置 {missing}，原有文件没有变动。请先安装或更新前置。',
    'mod-incompatible':
      '“{name}”和“{other}”不能同时使用，原有文件没有变动。请先禁用或更新其中一个。',
    'mod-duplicate': '“{name}”已经有一份：{file}。请先删除旧的那份再重试。',
    'mod-needed-by': '{dependents} 依赖“{name}”。去掉后可能无法启动，请一并处理这些项目。',
    'mod-restore-pending':
      '替换文件时中断，旧文件也还没放回去。请先停止服务器，再刷新列表，程序会自动恢复。',
    'mod-client-none': '朋友不用另外安装任何东西，用原版游戏就能加入。',
    'mod-client-unresolved':
      '无法确认朋友是否需要安装这些项目：{names}。请到它们的下载页面查看说明。',
  },
};
