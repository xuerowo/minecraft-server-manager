import type { Messages } from '../index';
import { diagnosis } from './diagnosis';
import { errors } from './errors';
import { map } from './map';
import { mods } from './mods';
import { network } from './network';
import { properties } from './properties';
import { ui } from './ui';

export const zhCN: Messages = { ...ui, diagnosis, errors, map, mods, network, properties };
