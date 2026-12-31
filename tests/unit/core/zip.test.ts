import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import type { Readable } from 'node:stream';
import { expect, test } from 'vitest';
import { ZipFile } from 'yazl';
import { withZip } from '@lib/zip';
import { inspectWorldSource } from '@lib/worldSource';
import { encodeNbt, tag } from '../map/support';
import { readTree, temporaryDirectory } from '../../helpers/temp';

const LEVEL = encodeNbt({ Data: tag.compound({ LevelName: tag.string('地圖') }) });

const zipWith = async (names: string[]): Promise<string> => {
  const zip = new ZipFile();
  zip.addBuffer(LEVEL, 'world/level.dat');
  const stand = names.map((name, index) => {
    const length = Buffer.byteLength(name);
    const fake = String.fromCharCode(97 + index).repeat(length);
    zip.addBuffer(Buffer.from('content'), fake);
    return [fake, name] as const;
  });
  zip.end();
  let bytes = (await buffer(zip.outputStream as Readable)).toString('latin1');
  for (const [fake, name] of stand)
    bytes = bytes.replaceAll(fake, () => Buffer.from(name).toString('latin1'));
  const path = join(await temporaryDirectory(), 'map.zip');
  await writeFile(path, Buffer.from(bytes, 'latin1'));
  return path;
};

const extractAll = async (path: string): Promise<Record<string, string>> => {
  const target = join(path, '..', 'out');
  await mkdir(target);
  await withZip(path, zip => zip.extract(target, name => name));
  return readTree(target);
};

test.each([
  'world/CON',
  'world/nul.txt',
  'world/COM1.dat',
  'world/lpt9.tar.gz',
  'aux/readme.txt',
  'world/con .txt',
  'world/data:stream',
  'C:evil.txt',
  'world/ends.',
  'world/ends ',
  'world /a.txt',
  'world/../../out.txt',
  'world\\..\\..\\out.txt',
  '\\\\server\\share.txt',
  '/rooted.txt',
  'world/zero\0.txt',
])('地圖壓縮檔裡有 %j 時拒絕匯入', async name => {
  await expect(inspectWorldSource(await zipWith([name]))).rejects.toMatchObject({
    code: 'archive-unsafe',
  });
});

test.each(['world/console.txt', 'world/com10.dat', 'world/auxiliary/a.txt', './world/.hidden'])(
  '一般檔名 %j 照常接受',
  async name => {
    expect(await inspectWorldSource(await zipWith([name]))).toHaveLength(1);
  },
);

test('備份裡的 aux.json 仍能解開，離開資料夾的路徑一律擋下', async () => {
  expect(await extractAll(await zipWith(['config/aux.json']))).toMatchObject({
    'config/aux.json': 'content',
  });
  for (const name of ['a/../../b', 'a:b', 'dots..', 'what?.txt'])
    await expect(extractAll(await zipWith([name]))).rejects.toMatchObject({
      code: 'archive-unsafe',
    });
});

test('兩個名稱其實是同一個檔案時擋下，不會互相蓋掉', async () => {
  await expect(extractAll(await zipWith(['SAME.txt', 'same.TXT']))).rejects.toMatchObject({
    code: 'archive-unsafe',
  });
});

test('項目數超過上限時，讀目錄前就停止', async () => {
  const path = await zipWith(['a.txt', 'b.txt']);
  let used = false;
  const open = (limit: number) =>
    withZip(
      path,
      zip => {
        used = true;
        return Promise.resolve(zip.entries.length);
      },
      limit,
    );
  await expect(open(2)).rejects.toMatchObject({ code: 'archive-too-large' });
  expect(used).toBe(false);
  expect(await open(3)).toBe(3);
});

test('打不開的壓縮檔不會一直占用檔案', async () => {
  const path = await zipWith(['a.txt']);
  const bytes = await readFile(path);
  const directory = bytes.readUInt32LE(bytes.length - 6);
  bytes.writeUInt32LE(0, directory);
  await writeFile(path, bytes);
  await expect(withZip(path, () => Promise.resolve())).rejects.toMatchObject({
    code: 'archive-corrupt',
  });
  await writeFile(path, 'replaced');
});
