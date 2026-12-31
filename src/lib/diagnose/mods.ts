import type { Evidence, Finding, Match, Rule } from './evidence';

interface Conflict {
  mod: string;
  dependency: string;
  range: string;
  missing: boolean;
  relation: 'depends' | 'breaks';
  index: number;
}

const PLATFORMS: Record<string, string> = {
  minecraft: 'Minecraft',
  fabricloader: 'Fabric Loader',
  forge: 'Forge',
  neoforge: 'NeoForge',
  java: 'Java',
};

const displayName = (evidence: Evidence, id: string): string => {
  const quoted = evidence.find(new RegExp(`'([^']+)' \\(${id.replace(/[^\w-]/g, '\\$&')}\\)`));
  return PLATFORMS[id] ?? quoted?.groups[0] ?? id;
};

const FABRIC_REASON = /(NEG_)?HARD_DEP\w* (\S+) \S+ \{(?:depends|breaks) (\S+) @ \[(.*?)\]\}/g;

const fabricConflicts = (evidence: Evidence): Conflict[] => {
  const reason = evidence.find(/^Reason: \[(.*)\]$/);
  if (!reason) return [];
  const fix = evidence.find(/^Fix: add \[(.*?)\], remove \[/)?.groups[0] ?? '';
  const human = evidence.find(/FormattedException: /)?.index ?? reason.index;
  return [...(reason.groups[0] ?? '').matchAll(FABRIC_REASON)].map(match => {
    const [, negative, mod = '', dependency = '', range = ''] = match;
    const explained = evidence.texts.findIndex(
      (text, index) =>
        index > human && text.includes(`(${mod})`) && text.includes(dependency) && /\d/.test(text),
    );
    return {
      mod: displayName(evidence, mod),
      dependency,
      range,
      missing: fix.includes(`add:${dependency} `),
      relation: negative ? 'breaks' : 'depends',
      index: explained === -1 ? reason.index : explained,
    };
  });
};

const FABRIC_SENTENCE =
  /Mod '(.+?)' \(\S+\) \S+ (?:requires|is incompatible with) (.+?)(?:, (?:which is missing|but only the wrong version is present|but a matching version is present)).*$/;

const fabricSentences = (evidence: Evidence): Conflict[] =>
  evidence.all(FABRIC_SENTENCE).map(({ index, groups: [mod = '', target = ''] }) => ({
    mod,
    dependency: /\(([^()]+)\)$/.exec(target)?.[1] ?? target.split(' ').at(-1) ?? target,
    range: target,
    missing: /which is missing/.test(evidence.texts[index] ?? ''),
    relation: 'depends',
    index,
  }));

const forgeTable = (evidence: Evidence): Conflict[] =>
  evidence
    .all(/Mod ID: '(.+?)', Requested by: '(.+?)', Expected range: '(.*?)', Actual version: '(.*?)'/)
    .map(({ index, groups: [dependency = '', mod = '', range = '', actual = ''] }) => ({
      mod,
      dependency,
      range,
      missing: actual === '[MISSING]',
      relation: 'depends',
      index,
    }));

const forgeSentences = (evidence: Evidence): Conflict[] =>
  evidence
    .all(/(?:^|[:] )Mod (\S+) requires (\w+) (\S.*)$/)
    .map(({ index, groups: [mod = '', dependency = '', range = ''] }) => ({
      mod,
      dependency,
      range,
      missing: /is not installed/.test(evidence.texts[index + 1] ?? ''),
      relation: 'depends',
      index,
    }));

const legacyForge = (evidence: Evidence): Conflict[] =>
  evidence
    .all(/MissingModsException: Mod (\S+) \((.+?)\) requires \[(\w+)(?:@(.*))?\]$/)
    .map(({ index, groups: [id = '', name = '', dependency = '', range = ''] }) => ({
      mod: name || id,
      dependency,
      range,
      missing: true,
      relation: 'depends',
      index,
    }));

const describe = (evidence: Evidence, conflicts: Conflict[]): Finding | undefined => {
  const first = conflicts[0];
  if (!first) return undefined;
  if (first.dependency === 'java' && first.relation === 'depends') {
    const required = Number(/\d+/.exec(first.range)?.[0]);
    const cause = /(?:^|\s)<=?/.test(first.range) ? 'java-too-new' : 'java-too-old';
    return { cause, params: { required }, at: [first.index] };
  }
  const missing = conflicts.filter(
    conflict => conflict.missing && !(conflict.dependency in PLATFORMS),
  );
  if (missing[0]) {
    const { mod } = missing[0];
    const dependencies = missing.filter(conflict => conflict.mod === mod);
    return {
      cause: 'mod-dependency-missing',
      params: {
        mod,
        dependency: [...new Set(dependencies.map(({ dependency }) => dependency))].join(', '),
      },
      at: dependencies.map(({ index }) => index),
    };
  }
  return {
    cause: 'mod-incompatible',
    params: { mod: first.mod, dependency: displayName(evidence, first.dependency) },
    at: [first.index],
  };
};

export const modConflicts: Rule = evidence => {
  for (const read of [fabricConflicts, fabricSentences, forgeTable, forgeSentences, legacyForge]) {
    const finding = describe(evidence, read(evidence));
    if (finding) return finding;
  }
  const refused = evidence.find(/^The mod (\S+) does not wish to run in Minecraft version/);
  if (refused)
    return {
      cause: 'mod-incompatible',
      params: { mod: refused.groups[0] ?? '', dependency: 'Minecraft' },
      at: [refused.index],
    };
  const language = evidence.find(/Mod File (.+?\.jar) needs language provider/);
  return (
    language && {
      cause: 'mod-incompatible',
      params: { mod: language.groups[0] ?? '', dependency: 'Forge' },
      at: [language.index],
    }
  );
};

export const modDuplicate: Rule = evidence => {
  const found =
    evidence.find(/Found a duplicate mod (\S+) at/) ??
    evidence.find(/Mod ID: '(\S+)' from mod files:/);
  return (
    found && {
      cause: 'mod-duplicate',
      params: { mod: displayName(evidence, found.groups[0] ?? '') },
      at: [found.index],
    }
  );
};

const crashed = (evidence: Evidence, found: Match, name = found.groups[0] ?? ''): Finding => {
  const reason = evidence.texts.findIndex(
    (text, index) => index > found.index && text.startsWith('Caused by: '),
  );
  return {
    cause: 'mod-crash',
    params: { mod: displayName(evidence, name) },
    at: reason === -1 ? [found.index] : [found.index, reason],
  };
};

const NAMED_CRASHES = [
  /Could not execute entrypoint stage '.+?' due to errors, provided by '(.+?)'/,
  /Error parsing or using Mixin config \S+ for mod (\S+)/,
  /Mixin apply for mod (\S+) failed/,
  /Failed to create mod instance\. ModID: ([\w-]+)/,
  /LoaderException: (\S+) Failed to load new mod instance/,
  /The Mod File .*[\\/]([^\\/]+\.jar) has mods that were not found/,
  /^\s*Failure message: .*\((\S+)\) has failed to load correctly/,
];

const PLATFORM_MODULES = new Set([
  'minecraft',
  'forge',
  'neoforge',
  'fml',
  'fmlcore',
  'java',
  'mixin',
]);

const frameOwner = (text: string, files: ReadonlySet<string>): string | undefined => {
  if (!/^\s+(?:at )?\S+\(/.test(text)) return undefined;
  const module = /TRANSFORMER\/([\w-]+)@/.exec(text)?.[1];
  if (module && !PLATFORM_MODULES.has(module)) return module;
  const jar = /(?:~?\[|^\s+(?:at )?)([^\s[\]/!%:?]+\.jar)/.exec(text)?.[1];
  return jar && files.has(jar) ? jar : undefined;
};

export const modCrash: Rule = evidence => {
  for (const pattern of NAMED_CRASHES) {
    const found = evidence.find(pattern);
    if (found) return crashed(evidence, found);
  }
  const { modFiles = [] } = evidence.input;
  const files = new Set(modFiles.map(file => file.replace(/^.*[\\/]/, '')));
  for (let index = evidence.reportStart; index < evidence.texts.length; index++) {
    const owner = frameOwner(evidence.texts[index] ?? '', files);
    if (owner === undefined) continue;
    const plugin = modFiles.some(file => /plugins[\\/]/.test(file) && file.endsWith(owner));
    const headline = evidence.texts.findIndex(
      (text, position) =>
        position >= evidence.reportStart && /^(?:[\w$]+\.)+[\w$]+(?:Exception|Error)\b/.test(text),
    );
    const at = [headline, index].filter(position => position >= 0);
    return plugin
      ? { cause: 'plugin-failed', params: { plugin: owner }, at }
      : { cause: 'mod-crash', params: { mod: owner }, at };
  }
  return undefined;
};

export const pluginFailed: Rule = (evidence): Finding | undefined => {
  const missing = evidence.find(
    /UnknownDependencyException: (?:Unknown\/missing dependency plugins: \[(.+?)\]|(\S+)$)/,
  );
  if (missing)
    return {
      cause: 'mod-dependency-missing',
      params: {
        mod:
          /to run '(.+?)'/.exec(evidence.texts[missing.index] ?? '')?.[1] ??
          /Could not load '(?:.*[\\/])?(.+?)'/.exec(evidence.before(missing.index))?.[1] ??
          '',
        dependency: missing.groups.find(Boolean) ?? '',
      },
      at: [missing.index],
    };
  const found =
    evidence.find(/^Error occurred while enabling (\S+) v/) ??
    evidence.find(/Could not load (?:plugin )?'(?:.*[\\/])?([^\\/']+\.jar)'/);
  return (
    found && {
      cause: 'plugin-failed',
      params: { plugin: found.groups[0] ?? '' },
      at: [found.index, found.index + 1],
    }
  );
};
