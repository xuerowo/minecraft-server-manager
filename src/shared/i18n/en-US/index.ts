import type { Messages } from '../index';
import { diagnosis } from './diagnosis';
import { map } from './map';
import { mods } from './mods';
import { network } from './network';

export const enUS: Messages = { diagnosis, map, mods, network };
