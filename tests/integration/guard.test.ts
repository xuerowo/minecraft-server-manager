import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { resolveServer } from '@lib/catalog';
import { readTextIfExists, writeFileAtomic } from '@lib/files';
import { downloadFile } from '@lib/http';
import { ServerProcess } from '@lib/serverProcess';
import { isProcessAlive, readSession } from '@lib/session';
import { buildGuard } from '../helpers/guard';
import { temporaryDirectory } from '../helpers/temp';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('process');
});

const prepare = async (port: number): Promise<string> => {
  const directory = await temporaryDirectory();
  const download = await resolveServer('vanilla', '26.4.1');
  await downloadFile(download.url, join(directory, 'server.jar'), download.verification);
  await writeFile(join(directory, 'eula.txt'), 'eula=true\n');
  await writeFile(
    join(directory, 'server.properties'),
    `server-port=${port}\nlevel-type=minecraft\\:flat\nview-distance=3\nonline-mode=false\n`,
  );
  return directory;
};

const args = ['-Xms512M', '-Xmx1G', '-jar', 'server.jar', 'nogui'];

test.concurrent(
  '正常啟動、下指令、存檔停止',
  async () => {
    const directory = await prepare(25711);
    const server = new ServerProcess({ directory, java: 'java', args, guard });
    const lines: string[] = [];
    server.on('line', line => lines.push(line));
    await expect
      .poll(() => lines.some(line => /Done \(/.test(line)), { timeout: 50_000 })
      .toBe(true);
    server.write('say 你好');
    await expect.poll(() => lines.some(line => line.includes('[Server] 你好'))).toBe(true);
    const exit = once(server, 'exit');
    server.write('stop');
    expect(await exit).toEqual([{ code: 0, forced: false }]);
    expect(lines.some(line => line.includes('Saving worlds'))).toBe(true);
  },
  90_000,
);

test.concurrent(
  '管理程式被強制結束時，伺服器自己存檔停止',
  async () => {
    const directory = await prepare(25712);
    const manager = spawn(process.execPath, [
      join(guard.directory, 'manager.js'),
      JSON.stringify({ directory, java: 'java', args, guard }),
    ]);
    let output = '';
    manager.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    await expect.poll(() => /Done \(/.test(output), { timeout: 50_000 }).toBe(true);
    const running = await readSession(directory);
    expect(isProcessAlive(running!.javaPid!)).toBe(true);

    spawn('taskkill', ['/F', '/PID', String(manager.pid)]);
    await expect
      .poll(async () => (await readSession(directory))?.endedAt, { timeout: 40_000 })
      .toBeTypeOf('number');
    expect(await readSession(directory)).toMatchObject({
      managerLost: true,
      forced: false,
      exitCode: 0,
    });
    expect(isProcessAlive(running!.javaPid!)).toBe(false);
    expect(await readFile(join(directory, 'logs/latest.log'), 'utf8')).toMatch(
      /Stopping server[\s\S]*Saving worlds/,
    );
  },
  120_000,
);

test('Java 路徑錯誤時回報失敗而不是沒有反應', async () => {
  const directory = await temporaryDirectory();
  const server = new ServerProcess({ directory, java: join(directory, 'none.exe'), args, guard });
  const [info] = await once(server, 'exit');
  expect(info).toMatchObject({ code: null, failure: expect.stringContaining('ENOENT') as string });
});

test('紀錄檔被頻繁讀取時仍能完整更新', async () => {
  const directory = await temporaryDirectory();
  const file = join(directory, 'record.json');
  await writeFileAtomic(file, '0');
  let writing = true;
  const reader = async (): Promise<void> => {
    while (writing) {
      expect(await readTextIfExists(file)).toMatch(/^\d+$/);
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  };
  const readers = Promise.all([reader(), reader(), reader()]);
  for (let value = 1; value <= 200; value++) await writeFileAtomic(file, String(value));
  writing = false;
  await readers;
  expect(await readTextIfExists(file)).toBe('200');
}, 60_000);
