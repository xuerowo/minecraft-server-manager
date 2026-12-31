import type { Messages } from '../index';

export const map: Messages['map'] = {
  errors: {
    'map-unreadable':
      "Can't read the map files for “{world}”. Check that the folder still exists and no other program has it locked, then refresh.",
    'map-no-terrain':
      "This world doesn't have enough terrain to draw a map yet. Start the server, explore a little, then come back.",
    'level-unreadable':
      "Can't read the world info for “{world}”. Its level.dat may be damaged. Restore the world from a backup.",
  },
};
