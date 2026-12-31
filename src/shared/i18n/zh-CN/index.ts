import type { Messages } from '../index';
import { diagnosis } from './diagnosis';
import { map } from './map';
import { mods } from './mods';
import { network } from './network';

export const zhCN: Messages = { diagnosis, map, mods, network };
