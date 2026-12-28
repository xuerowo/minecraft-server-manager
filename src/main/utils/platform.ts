import { spawn, type ChildProcess } from 'child_process';
import { createServer } from 'net';
import { platform as osPlatform } from 'os';

export const platform = osPlatform();
const isUnpackaged = Boolean((process as NodeJS.Process & { defaultApp?: boolean }).defaultApp);
export const isDev = process.env.NODE_ENV ? process.env.NODE_ENV === 'development' : isUnpackaged;
export const isWin = platform === 'win32';
export const isMac = platform === 'darwin';
export const isLinux = platform === 'linux';

export const getExecutableExtension = (): string => {
  return isWin ? '.exe' : '';
};

export const getJavaExecutable = (): string => {
  return `java${getExecutableExtension()}`;
};

export const killProcessTree = (child: ChildProcess): void => {
  if (child.exitCode !== null || child.signalCode !== null) return;

  if (isWin && child.pid) {
    const taskkill = spawn('taskkill', ['/F', '/T', '/PID', child.pid.toString()]);
    taskkill.on('error', error => {
      console.error('taskkill 執行錯誤:', error);
      child.kill();
    });
    taskkill.on('close', code => {
      if (code) child.kill();
    });
    return;
  }

  child.kill('SIGKILL');
};

export const isPortAvailable = (port: number): Promise<boolean> =>
  new Promise(resolve => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, () => probe.close(() => resolve(true)));
  });
