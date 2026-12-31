const CONTINUING_DEATHS = [
  'blew up',
  'burned to death',
  'died because not just the floor is lava',
  'died because of',
  'died from dehydration',
  "didn't want to live in the same world as",
  'discovered the floor was lava',
  'drowned (?:whilst|while) trying to escape',
  'experienced kinetic energy',
  'fell from a high place',
  'fell off',
  'fell out of the (?:water|world)',
  'fell too far and was finished by',
  'fell while climbing',
  'froze to death',
  'hit the ground too hard',
  'left the confines of this world',
  'starved to death',
  'suffocated in a wall',
  'tried to swim in lava',
  'walked into (?:a cactus|fire|(?:the )?danger zone)',
  'was blown up by',
  'was burn(?:t|ed) to a crisp',
  'was doomed to fall',
  'was fireballed by',
  'was frozen to death by',
  'was impaled (?:by|on)',
  'was killed (?:by|whilst|while|trying)',
  'was obliterated by',
  'was poked to death by',
  'was pricked to death',
  'was pummeled by',
  "was roasted in dragon(?:'s)? breath",
  'was shot by',
  'was skewered by',
  'was slain by',
  'was smashed by',
  'was speared by',
  'was squashed by',
  'was squished too much',
  'was struck by lightning',
  'was stung to death',
  'went off with a bang',
  'went up in flames',
  'withered away',
];
const ENDING_DEATHS = ['died', 'drowned', 'was killed'];

export const DEATH = new RegExp(
  `^(?:Actually, (?:the )?message was too long to deliver fully\\. Sorry! Here's (?:a )?stripped version: )?` +
    `(?:(.+?) (?:(?:${CONTINUING_DEATHS.join('|')})(?: .*)?|(?:${ENDING_DEATHS.join('|')}))` +
    `|.+ showed (.+?) that not just the floor is lava(?: using .+)?)$`,
);

export const ADVANCEMENT =
  /^(.+?) has (?:made the advancement|completed the challenge|reached the goal|just earned the achievement) \[(.*)\]$/;

export const LOGGED_IN = /^([^\s[\]()<>:]+)\[.*\] logged in with entity id \d+ at \(/;
export const LOST_CONNECTION = /^([^\s[\]()<>:/]+) lost connection: (.*)$/;
export const JOINED = /^(.+?)(?: \(formerly known as .+\))? joined the game\.?$/;
export const LEFT = /^(.+?) left the game\.?$/;
export const READY = /^Done \([\d.,]+ ?s\)!/;
export const STOPPING = /^Stopping server$/;

export const ISSUED_COMMAND = /^(.+?) issued server command: \//;
export const COMMAND_FEEDBACK = /^\[([^[\]:]+): .+\]$/;

export const MESSAGE = /^<(.+?)> /;
export const TEAM_MESSAGE = /^\S.{0,80}? <(.+?)> /;
export const ANNOUNCEMENT = /^\[(.+?)\] /;
export const EMOTE = /^\* (.+?) /;
export const PLUGIN_MESSAGE =
  /^(?:\[[^\]]{1,32}\] ?|\([^)]{1,32}\) ?)*([^\s[\]()<>:,|»›]+) ?(?:\[[^\]]{0,32}\] ?)?(?::|»|›|>|->|\|) \S/u;

export const TRACE =
  /^\s+at \S|^\s*\.\.\. \d+ (?:more|common frames omitted)|^\s*(?:Caused by|Suppressed): |^(?:[\w$]+\.)+[\w$]*(?:Exception|Error|Throwable)\b|^Exception in thread /;
export const LAUNCH_ERROR =
  /^(?:Error|錯誤|错误): |^Error occurred during initialization|^Exception in thread |^(?:Unrecognized|Improperly specified|Conflicting|Invalid \w+ heap)/;
export const LAUNCH_WARNING = /^WARNING: | VM warning: /;
