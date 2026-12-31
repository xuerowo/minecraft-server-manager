import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '@shared/errors';
import type { LaunchSettings } from '@shared/types';
import { isMissing, readTextIfExists, toFileError, writeFileAtomic } from './files';
import { updateProperties } from './propertiesFile';

export const SCRIPT_NAME = 'start.bat';

export interface LaunchCommand {
  java: string;
  jvmArgs: string[];
  target: string[];
  programArgs: string[];
}

export const DEFAULT_COMMAND: LaunchCommand = {
  java: 'java',
  jvmArgs: ['-Xms1G', '-Xmx2G'],
  target: ['-jar', 'server.jar'],
  programArgs: ['nogui'],
};

const JAVA_LINE =
  /^(\s*@?(?:call\s+)?)("[^"]*\bjavaw?(?:\.exe)?"|(?:[^\s"]*[\\/])?javaw?(?:\.exe)?)(\s+.*)$/i;

const tokenize = (text: string): string[] =>
  (text.match(/(?:"[^"]*"|[^\s"])+/g) ?? []).map(t => t.replace(/"/g, ''));

const quote = (token: string): string => (/[\s&|<>^()]/.test(token) ? `"${token}"` : token);

const expand = (text: string, environment: NodeJS.ProcessEnv): string =>
  text
    .replace(/%%/g, '\0')
    .replace(/%([^%]+)%/g, (whole, name: string) => {
      const value = environment[name] ?? environment[name.toUpperCase()];
      if (value === undefined)
        throw new AppError('launch-script-invalid', { file: SCRIPT_NAME, detail: whole });
      return value;
    })
    .replace(/\0/g, '%');

const parseArguments = (tokens: string[]): Omit<LaunchCommand, 'java'> => {
  const jar = tokens.indexOf('-jar');
  if (jar !== -1) {
    return {
      jvmArgs: tokens.slice(0, jar),
      target: tokens.slice(jar, jar + 2),
      programArgs: tokens.slice(jar + 2),
    };
  }
  const argumentFile = tokens.findLastIndex(
    token => /^@.*args\.txt$/i.test(token) && !/user_jvm_args/i.test(token),
  );
  if (argumentFile === -1)
    throw new AppError('launch-script-invalid', { file: SCRIPT_NAME, detail: '-jar' });
  return {
    jvmArgs: tokens.slice(0, argumentFile),
    target: tokens.slice(argumentFile, argumentFile + 1),
    programArgs: tokens.slice(argumentFile + 1).filter(token => token !== '%*'),
  };
};

const isServerLine = (line: string): boolean =>
  JAVA_LINE.test(line) && /-jar\s|@\S*args\.txt/i.test(line);

export const parseScript = (
  script: string,
  environment: NodeJS.ProcessEnv = process.env,
): LaunchCommand => {
  const line = script.split(/\r?\n/).find(isServerLine);
  const match = line ? JAVA_LINE.exec(line) : null;
  if (!match) throw new AppError('launch-script-invalid', { file: SCRIPT_NAME, detail: 'java' });
  const tokens = tokenize((match[3] ?? '').replace(/%\*/g, ''));
  return {
    java: expand((match[2] ?? 'java').replace(/"/g, ''), environment),
    ...parseArguments(tokens.map(token => expand(token, environment))),
  };
};

const portablePath = (path: string, environment: NodeJS.ProcessEnv): string => {
  for (const name of ['LOCALAPPDATA', 'APPDATA', 'USERPROFILE']) {
    const base = environment[name];
    if (base && path.toLowerCase().startsWith(`${base.toLowerCase()}\\`))
      return `%${name}%${path.slice(base.length)}`;
  }
  return path;
};

export const formatCommand = (
  command: LaunchCommand,
  environment: NodeJS.ProcessEnv = process.env,
): string => {
  const java = portablePath(command.java, environment);
  const args = [...command.jvmArgs, ...command.target, ...command.programArgs]
    .map(token => token.replace(/%/g, '%%'))
    .map(quote);
  return [java === 'java' ? java : `"${java}"`, ...args].join(' ');
};

export const renderScript = (command: LaunchCommand, existing: string | null): string => {
  const formatted = formatCommand(command);
  if (existing) {
    const newline = existing.includes('\r\n') ? '\r\n' : '\n';
    const lines = existing.split(/\r?\n/);
    const index = lines.findIndex(isServerLine);
    if (index !== -1) {
      const prefix = JAVA_LINE.exec(lines[index] ?? '')?.[1] ?? '';
      lines[index] = prefix + formatted;
      return lines.join(newline);
    }
  }
  return ['@echo off', 'cd /d "%~dp0"', formatted, 'pause', ''].join('\r\n');
};

export const readCommand = async (serverDir: string): Promise<LaunchCommand> => {
  const script = await readTextIfExists(join(serverDir, SCRIPT_NAME));
  return script === null ? DEFAULT_COMMAND : parseScript(script);
};

export const writeCommand = async (serverDir: string, command: LaunchCommand): Promise<void> => {
  const path = join(serverDir, SCRIPT_NAME);
  await writeFileAtomic(path, renderScript(command, await readTextIfExists(path)));
};

export const setScriptAside = async (serverDir: string): Promise<void> => {
  const path = join(serverDir, SCRIPT_NAME);
  const aside = join(serverDir, `start-old-${Date.now()}.bat`);
  await rename(path, aside).catch((error: unknown) => {
    if (!isMissing(error)) throw toFileError(error, path);
  });
};

const takeOption = (
  args: string[],
  names: readonly string[],
): { value: string | undefined; rest: string[] } => {
  const index = args.findIndex(arg => names.includes(arg.split('=')[0] ?? ''));
  if (index === -1) return { value: undefined, rest: args };
  const [, ...inline] = (args[index] ?? '').split('=');
  const attached = inline.length > 0;
  return {
    value: attached ? inline.join('=') : args[index + 1],
    rest: args.toSpliced(index, attached ? 1 : 2),
  };
};

const PROPERTY_OPTIONS = {
  'level-name': ['--world', '-w'],
  'server-port': ['--port', '-p'],
} as const;

const programOption = (command: LaunchCommand, ...names: readonly string[]): string | undefined =>
  takeOption(command.programArgs, names).value;

export const assertWorldInside = (command: LaunchCommand): void => {
  const universe = programOption(command, '--universe', '-W');
  if (universe !== undefined)
    throw new AppError('launch-script-invalid', { file: SCRIPT_NAME, detail: universe });
};

export const propertyOverrides = (
  command: LaunchCommand,
): Partial<Record<keyof typeof PROPERTY_OPTIONS, string>> =>
  Object.fromEntries(
    Object.entries(PROPERTY_OPTIONS).flatMap(([key, names]) => {
      const value = programOption(command, ...names);
      return value === undefined ? [] : [[key, value]];
    }),
  );

export const movePropertiesOutOfScript = async (serverDir: string): Promise<boolean> => {
  const command = await readCommand(serverDir);
  const overrides = propertyOverrides(command);
  if (Object.keys(overrides).length === 0) return false;
  const programArgs = Object.values(PROPERTY_OPTIONS).reduce<string[]>(
    (args, names) => takeOption(args, names).rest,
    command.programArgs,
  );
  await updateProperties(serverDir, overrides);
  await writeCommand(serverDir, { ...command, programArgs });
  return true;
};

const MEMORY_FLAG = /^-Xm([sx])(\d+)([kmgt]?)$/i;
const UNIT_TO_MB: Record<string, number> = {
  '': 1 / 1024 / 1024,
  k: 1 / 1024,
  m: 1,
  g: 1024,
  t: 1024 * 1024,
};

const readMemory = (args: string[], kind: 's' | 'x'): number | undefined => {
  const match = args
    .map(arg => MEMORY_FLAG.exec(arg))
    .findLast(found => found?.[1]?.toLowerCase() === kind);
  return match
    ? Math.round(Number(match[2]) * (UNIT_TO_MB[(match[3] ?? '').toLowerCase()] ?? 1))
    : undefined;
};

export const toLaunchSettings = (command: LaunchCommand): LaunchSettings => {
  const max = readMemory(command.jvmArgs, 'x') ?? 2048;
  return {
    maxMemoryMb: max,
    minMemoryMb: Math.min(readMemory(command.jvmArgs, 's') ?? 1024, max),
    javaArgs: command.jvmArgs
      .filter(arg => !MEMORY_FLAG.test(arg))
      .map(quote)
      .join(' '),
    ...(command.java === 'java' ? {} : { javaPath: command.java }),
  };
};

export const applyLaunchSettings = (
  command: LaunchCommand,
  settings: LaunchSettings,
): LaunchCommand => {
  const { minMemoryMb, maxMemoryMb } = settings;
  if (
    !Number.isInteger(maxMemoryMb) ||
    maxMemoryMb < 512 ||
    minMemoryMb > maxMemoryMb ||
    minMemoryMb < 128
  ) {
    throw new AppError('memory-invalid');
  }
  const extra = tokenize(settings.javaArgs);
  const isMisplaced = (token: string, index: number): boolean =>
    !/^[-@]/.test(token) && !/^--[^=]+$/.test(extra[index - 1] ?? '');
  if (
    extra.some(
      (token, index) => token === '-jar' || MEMORY_FLAG.test(token) || isMisplaced(token, index),
    )
  ) {
    throw new AppError('launch-script-invalid', { file: SCRIPT_NAME, detail: settings.javaArgs });
  }
  return {
    ...command,
    java: settings.javaPath ?? 'java',
    jvmArgs: [...extra, `-Xms${minMemoryMb}M`, `-Xmx${maxMemoryMb}M`],
  };
};
