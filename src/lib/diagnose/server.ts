import { compareVersions } from '../version';
import type { Evidence, Finding, Rule } from './evidence';
import { formatMemory } from './launch';

const LISTENING = /^Starting Minecraft server on (.*):(\d+)$/i;
const NEARLY_FULL_BYTES = 50 * 1024 * 1024;

export const eulaNotAccepted: Rule = evidence => {
  const found = evidence.find(/^You need to agree to the EULA/);
  return found && { cause: 'eula-not-accepted', at: [found.index] };
};

export const portInUse: Rule = evidence => {
  const failed = evidence.find(/BindException: (?:Address already in use|Permission denied)/);
  if (!failed || !evidence.find(/FAILED TO BIND TO PORT/)) return undefined;
  const listening = evidence.find(LISTENING);
  return {
    cause: 'port-in-use',
    params: { port: Number(listening?.groups[1] ?? evidence.input.port) },
    at: [failed.index],
  };
};

export const worldLocked: Rule = evidence => {
  const found = evidence.find(
    /already locked \(possibly by other Minecraft instance|save is being accessed from another location|another process has locked a portion of the file|另一個程序已鎖定檔案的一部分|另一个程序已锁定文件的一部分/,
  );
  return found && { cause: 'world-locked', at: [found.index] };
};

export const diskFull: Rule = evidence => {
  const message = evidence.find(
    /No space left on device|not enough space on the disk|磁碟的?空間不足|磁盘空间不足|磁碟已滿/,
  );
  if (message) return { cause: 'disk-full', at: [message.index] };
  const { freeDiskBytes } = evidence.input;
  const failedWrite = evidence.find(/java\.io\.IOException/);
  return failedWrite && freeDiskBytes !== undefined && freeDiskBytes < NEARLY_FULL_BYTES
    ? { cause: 'disk-full', at: [failedWrite.index] }
    : undefined;
};

export const outOfMemory: Rule = evidence => {
  const found = evidence.find(/java\.lang\.OutOfMemoryError/);
  return (
    found && {
      cause: 'out-of-memory',
      params: { memory: formatMemory(evidence.input.memoryMb) },
      at: [found.index],
    }
  );
};

const isWorldNewer = ({ version, worldVersion }: Evidence['input']): boolean =>
  version !== undefined && worldVersion !== undefined && compareVersions(worldVersion, version) > 0;

export const worldNewer: Rule = evidence => {
  const { version, worldVersion, stage } = evidence.input;
  const versions = {
    ...(worldVersion ? { world: worldVersion } : {}),
    ...(version ? { server: version } : {}),
  };
  const found =
    evidence.find(/^This world was created by an incompatible version/) ??
    evidence.find(/chunk saved with newer version of minecraft/) ??
    evidence.find(/No key dimensions in MapLike\[\{\}\]; No key seed in MapLike\[\{\}\]/);
  if (found) return { cause: 'world-newer', params: versions, at: [found.index] };
  if (stage !== 'starting' || !isWorldNewer(evidence.input)) return undefined;
  const conversion = evidence.find(/DETECTED OLD PLAYER DIRECTORY IN THE WORLD SAVE/);
  return conversion && { cause: 'world-newer', params: versions, at: [conversion.index] };
};

export const worldCorrupt: Rule = evidence => {
  const found =
    evidence.find(/World files may be corrupted/) ??
    evidence.find(/^(?:Failed to load world data from|Exception reading) .*level\.dat/);
  return found && { cause: 'world-corrupt', at: [found.index] };
};

const invalid = (where: string, ...at: number[]): Finding => ({
  cause: 'config-invalid',
  params: { where },
  at,
});

const serverAddress: Rule = evidence => {
  const unassigned = evidence.find(/BindException: Cannot assign requested address/);
  if (unassigned) return invalid('server.properties: server-ip', unassigned.index);
  const unknownHost = evidence
    .all(/^java\.net\.UnknownHostException/)
    .find(({ index }) => /Encountered an unexpected exception|^$/.test(evidence.before(index)));
  return unknownHost && invalid('server.properties: server-ip', unknownHost.index);
};

const PROPERTY_ERRORS: [RegExp, string][] = [
  [/IllegalArgumentException: port out of range/, 'server.properties: server-port'],
  [/IllegalArgumentException: Malformed \\uxxxx encoding/, 'server.properties'],
  [
    /TLS is enabled but keystore is not configured/,
    'server.properties: management-server-tls-keystore',
  ],
];

const serverProperties: Rule = evidence => {
  for (const [pattern, where] of PROPERTY_ERRORS) {
    const found = evidence.find(pattern);
    if (found) return invalid(where, found.index);
  }
  const named = evidence.find(/Could not load invalidly configured property '(.+?)'/);
  if (named) return invalid(`server.properties: ${named.groups[0]}`, named.index);
  const json = evidence
    .all(/^com\.google\.gson\.JsonParseException: .*MalformedJsonException/)
    .find(({ index }) => /Failed to start the minecraft server/.test(evidence.before(index)));
  return json && invalid('server.properties: generator-settings', json.index);
};

const yamlFiles: Rule = evidence => {
  const named = evidence.find(
    /Failed to load configuration file: (\S+\.yml)|Could not load (\S+\.yml), please correct your syntax errors/,
  );
  if (named) return invalid(named.groups.find(Boolean) ?? '', named.index);
  const paper = evidence.find(/configurate\.loader\.ParsingException/);
  const global = evidence.find(/initializeGlobalConfiguration/);
  return (
    paper &&
    invalid(global ? 'config/paper-global.yml' : 'config/paper-world-defaults.yml', paper.index)
  );
};

const dataPacks: Rule = evidence => {
  const pack = evidence.find(/Failed to parse (\S+) from pack (?:file\/)?(\S+)/);
  if (pack) return invalid(`datapacks/${pack.groups[1]}`, pack.index);
  const failed =
    evidence.find(/^Failed to load datapacks, can't proceed with server load/) ??
    evidence.find(/JsonParseException: Error loading registry data/);
  return failed && invalid('datapacks', failed.index);
};

export const configInvalid: Rule = evidence =>
  serverAddress(evidence) ??
  serverProperties(evidence) ??
  yamlFiles(evidence) ??
  dataPacks(evidence);

export const watchdog: Rule = evidence => {
  const found = evidence.find(/^A single server tick took ([\d.,]+) seconds/);
  if (found)
    return {
      cause: 'watchdog',
      params: { seconds: Math.round(Number(found.groups[0]?.replace(',', '.'))) },
      at: [found.index],
    };
  const frozen = evidence.find(/^The server has stopped responding!|^Description: Watching Server/);
  return frozen && { cause: 'watchdog', at: [frozen.index] };
};
