import { promises as fs } from 'fs';
import { join } from 'path';
import type { ServerCreationConfig } from '../../shared/types';
import { isWin } from './platform';

export const DEFAULT_JVM_ARGS = ['-Xms1G', '-Xmx2G'];
const JAVA_COMMAND_PATTERN = /^\s*@?(?:exec\s+)?(?:"[^"]*\bjavaw?(?:\.exe)?"|(?:\S*[\\/])?javaw?(?:\.exe)?)\s+(.*)$/gim;

export const buildJavaCommand = (config: ServerCreationConfig): string =>
  ['java', ...(config.javaArgs ?? []), `-Xms${config.minMemory}`, `-Xmx${config.maxMemory}`, '-jar', 'server.jar', 'nogui'].join(' ');

export const escapeBatch = (command: string): string => command.replace(/%/g, '%%');

const tokenize = (commandLine: string): string[] =>
  (commandLine.match(/(?:"[^"]*"|[^\s"])+/g) ?? []).map(token => token.replace(/"/g, ''));

export const parseJvmArgs = (script: string): string[] => {
  const commands = Array.from(script.matchAll(JAVA_COMMAND_PATTERN), match => tokenize(match[1]));
  const tokens = commands.find(command => command.includes('-jar'));

  if (!tokens) {
    throw new Error('找不到「java … -jar」啟動指令');
  }

  const jvmArgs = tokens.slice(0, tokens.indexOf('-jar'));
  const variable = jvmArgs.find(arg => (isWin ? /%[^%]+%/.test(arg.replace(/%%/g, '')) : arg.includes('$')));
  if (variable) {
    throw new Error(`不支援在 Java 參數中使用變數: ${variable}`);
  }

  return isWin ? jvmArgs.map(arg => arg.replace(/%%/g, '%')) : jvmArgs;
};

export const readJvmArgs = async (serverPath: string): Promise<string[]> => {
  const scriptName = isWin ? 'start.bat' : 'start.sh';

  try {
    return parseJvmArgs(await fs.readFile(join(serverPath, scriptName), 'utf-8'));
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code === 'ENOENT' ? '檔案不存在' : (error as Error).message;
    throw new Error(`無法讀取 ${scriptName} 的啟動參數: ${reason}`);
  }
};
