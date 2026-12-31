import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SYSTEM_DIRECTORY = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');

export const runSystemTool = async (
  tool: string,
  args: string[],
  timeout = 15_000,
): Promise<string> => {
  const { stdout } = await execFileAsync(join(SYSTEM_DIRECTORY, tool), args, {
    timeout,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
};

export const runPowerShell = (script: string): Promise<string> =>
  runSystemTool('WindowsPowerShell\\v1.0\\powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ]);
