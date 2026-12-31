import type { Messages } from '../index';

export const map: Messages['map'] = {
  errors: {
    'map-unreadable':
      '读不到“{world}”的地图文件。请确认文件夹还在、没有被其他程序占用，然后刷新重试。',
    'map-no-terrain': '这个世界的地形还太少，画不出地图。开服进去走一走，再回来查看。',
    'level-unreadable': '读不到“{world}”的存档信息，level.dat 可能已损坏。请用备份恢复这个存档。',
  },
};
