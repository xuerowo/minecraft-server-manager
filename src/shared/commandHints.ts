type Slot = 'player' | readonly string[];

const EFFECT_ACTIONS = ['give', 'clear'] as const;
const GAME_MODES = ['survival', 'creative', 'adventure', 'spectator'] as const;
const LIST_ACTIONS = ['add', 'remove', 'list'] as const;
const SELECTORS = ['@a', '@p', '@r', '@e'] as const;

const COMMANDS: Record<string, readonly Slot[]> = {
  advancement: [['grant', 'revoke'], 'player', ['everything', 'only', 'from', 'through', 'until']],
  attribute: ['player'],
  ban: ['player'],
  'ban-ip': ['player'],
  banlist: [['players', 'ips']],
  bossbar: [['add', 'get', 'list', 'remove', 'set']],
  clear: ['player'],
  clone: [],
  damage: ['player'],
  data: [
    ['get', 'merge', 'modify', 'remove'],
    ['block', 'entity', 'storage'],
  ],
  datapack: [['list', 'enable', 'disable']],
  defaultgamemode: [GAME_MODES],
  deop: ['player'],
  difficulty: [['peaceful', 'easy', 'normal', 'hard']],
  effect: [EFFECT_ACTIONS, 'player'],
  enchant: ['player'],
  execute: [['as', 'at', 'if', 'in', 'positioned', 'run', 'unless']],
  experience: [['add', 'set', 'query'], 'player'],
  fill: [],
  forceload: [['add', 'remove', 'query']],
  function: [],
  gamemode: [GAME_MODES, 'player'],
  gamerule: [],
  give: ['player'],
  help: [],
  item: [
    ['modify', 'replace'],
    ['block', 'entity'],
  ],
  kick: ['player'],
  kill: ['player'],
  list: [['uuids']],
  locate: [['structure', 'biome', 'poi']],
  loot: [['give', 'insert', 'replace', 'spawn'], 'player'],
  msg: ['player'],
  op: ['player'],
  pardon: ['player'],
  'pardon-ip': [],
  particle: [],
  place: [['feature', 'jigsaw', 'structure', 'template']],
  playsound: [],
  recipe: [['give', 'take'], 'player'],
  reload: [],
  ride: ['player', ['mount', 'dismount']],
  'save-all': [['flush']],
  'save-off': [],
  'save-on': [],
  say: [],
  schedule: [['function', 'clear']],
  scoreboard: [['objectives', 'players']],
  seed: [],
  setblock: [],
  setidletimeout: [],
  setworldspawn: [],
  spawnpoint: ['player'],
  spectate: ['player', 'player'],
  spreadplayers: [],
  stop: [],
  stopsound: ['player'],
  summon: [],
  tag: ['player', LIST_ACTIONS],
  team: [['add', 'empty', 'join', 'leave', 'list', 'modify', 'remove']],
  teleport: ['player', 'player'],
  tell: ['player'],
  tellraw: ['player'],
  tick: [['query', 'rate', 'freeze', 'unfreeze', 'step', 'sprint']],
  time: [
    ['set', 'add', 'query'],
    ['day', 'noon', 'night', 'midnight'],
  ],
  title: ['player', ['title', 'subtitle', 'actionbar', 'clear', 'reset', 'times']],
  tp: ['player', 'player'],
  transfer: [],
  weather: [['clear', 'rain', 'thunder']],
  whitelist: [['add', 'remove', 'list', 'on', 'off', 'reload'], 'player'],
  worldborder: [['add', 'center', 'damage', 'get', 'set', 'warning']],
};

const NAMES = Object.keys(COMMANDS);

const candidates = (words: string[], players: readonly string[]): readonly string[] => {
  const [name = '', ...rest] = words;
  if (rest.length === 0) return NAMES;
  const slot = Object.hasOwn(COMMANDS, name) ? COMMANDS[name]?.[rest.length - 1] : undefined;
  return slot === 'player' ? [...players, ...SELECTORS] : (slot ?? []);
};

export const suggest = (text: string, players: readonly string[], limit = 8): string[] => {
  const words = text.trimStart().replace(/^\//, '').split(/\s+/);
  const typed = words.at(-1)?.toLowerCase() ?? '';
  if (words.length === 1 && !typed) return [];
  const found = candidates(words, players).filter(word => word.toLowerCase().startsWith(typed));
  return found.length === 1 && found[0]?.toLowerCase() === typed ? [] : found.slice(0, limit);
};

export const complete = (text: string, choice: string): string =>
  `${text.replace(/[^\s/]*$/, '')}${choice} `;
