import { mkdir, readFile, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import type { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { beforeEach, expect, test, vi } from 'vitest';
import { ZipFile } from 'yazl';
import { copyWorldInto, inspectWorldSource } from '@lib/worldSource';
import { encodeNbt, tag } from '../map/support';
import { readTree, temporaryDirectory } from '../../helpers/temp';

vi.mock('node:fs/promises', async original => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, statfs: vi.fn(actual.statfs) };
});

beforeEach(() => {
  vi.mocked(statfs).mockReset();
  vi.mocked(statfs).mockResolvedValue({ bavail: 1e12, bsize: 1 } as never);
});

const level = (name: string, version: string): Buffer =>
  gzipSync(
    encodeNbt({
      Data: tag.compound({
        LevelName: tag.string(name),
        Version: tag.compound({ Name: tag.string(version) }),
      }),
    }),
  );

const FILES: Record<string, Buffer> = {
  'maps/castle/level.dat': level('城堡', '1.16.5'),
  'maps/castle/region/r.0.0.mca': Buffer.alloc(1000),
  'maps/castle/datapacks/traps/pack.mcmeta': Buffer.from('{}'),
  'maps/castle_nether/DIM-1/region/r.0.0.mca': Buffer.alloc(5000),
  'maps/castle_the_end/level.dat': level('終界', '1.16.5'),
  'maps/castle_the_end/DIM1/region/r.0.0.mca': Buffer.alloc(3000),
  'maps/island/level.dat': level('海島', '1.20.1'),
  'maps/island/resources.zip': Buffer.alloc(100),
  'readme.txt': Buffer.alloc(9000),
};

const asFolder = async (files: Record<string, Buffer>): Promise<string> => {
  const root = await temporaryDirectory();
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
};

const asArchive = async (files: Record<string, Buffer>): Promise<string> => {
  const zip = new ZipFile();
  for (const [path, content] of Object.entries(files)) zip.addBuffer(content, path);
  zip.end();
  const path = join(await temporaryDirectory(), 'pack.zip');
  await writeFile(path, await buffer(zip.outputStream as Readable));
  return path;
};

const forms = [
  ['壓縮檔', asArchive],
  ['資料夾', asFolder],
] as const;

test.each(forms)('%s裡的每張地圖各自回報大小、版本與附帶內容', async (_name, pack) => {
  const found = await inspectWorldSource(await pack(FILES));
  const sizeOf = (...prefixes: string[]): number =>
    Object.entries(FILES)
      .filter(([path]) => prefixes.some(prefix => path.startsWith(`${prefix}/`)))
      .reduce((sum, [, content]) => sum + content.length, 0);
  expect(
    found.map(({ label, level: info, size, hasDatapacks, hasResourcePack }) => ({
      label,
      version: info.versionName,
      size,
      hasDatapacks,
      hasResourcePack,
    })),
  ).toEqual([
    {
      label: 'castle',
      version: '1.16.5',
      size: sizeOf('maps/castle', 'maps/castle_nether', 'maps/castle_the_end'),
      hasDatapacks: true,
      hasResourcePack: false,
    },
    {
      label: 'island',
      version: '1.20.1',
      size: sizeOf('maps/island'),
      hasDatapacks: false,
      hasResourcePack: true,
    },
  ]);
});

test.each(forms)('從%s複製時帶上地獄與終界，進度以全部大小計算', async (_name, pack) => {
  const source = await pack(FILES);
  const [castle] = await inspectWorldSource(source);
  if (!castle) throw new Error('missing');
  const target = await temporaryDirectory();
  const progress: [number, number][] = [];
  await copyWorldInto(source, castle, target, '新世界', {
    onProgress: (done, total) => progress.push([done, total]),
  });
  expect(Object.keys(await readTree(target)).sort()).toEqual([
    '新世界/datapacks/traps/pack.mcmeta',
    '新世界/level.dat',
    '新世界/region/r.0.0.mca',
    '新世界_nether/DIM-1/region/r.0.0.mca',
    '新世界_the_end/DIM1/region/r.0.0.mca',
    '新世界_the_end/level.dat',
  ]);
  expect(progress.at(-1)).toEqual([castle.size, castle.size]);
  expect(progress.map(([done]) => done)).toEqual(
    progress.map(([done]) => done).toSorted((a, b) => a - b),
  );
});

test.each(forms)('%s連同地獄與終界放不下時，一個檔案都不寫', async (_name, pack) => {
  const source = await pack(FILES);
  const [castle] = await inspectWorldSource(source);
  if (!castle) throw new Error('missing');
  const spare = 500 * 1024 * 1024;
  vi.mocked(statfs).mockResolvedValue({ bavail: spare + castle.size - 1, bsize: 1 } as never);
  const target = await temporaryDirectory();
  await expect(copyWorldInto(source, castle, target, 'w')).rejects.toMatchObject({
    code: 'disk-full',
  });
  expect(await readTree(target)).toEqual({});
});

test('解開後大得不合理的 level.dat 不會整份解開，其他地圖仍可使用', async () => {
  const bomb = gzipSync(Buffer.alloc(100 * 1024 * 1024));
  const source = await asArchive({ 'bomb/level.dat': bomb, 'fine/level.dat': level('好', '1.21') });
  expect((await inspectWorldSource(source)).map(world => world.label)).toEqual(['fine']);
  await expect(
    inspectWorldSource(await asArchive({ 'bomb/level.dat': bomb })),
  ).rejects.toMatchObject({ code: 'archive-no-world' });
});

test('地圖多到不合理時直接說明，不逐一解析', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 101 }, (_, index) => [`w${index}/level.dat`, Buffer.from('x')]),
  );
  await expect(inspectWorldSource(await asArchive(files))).rejects.toMatchObject({
    code: 'archive-too-large',
  });
});

test('宣稱解開後超過上限的壓縮檔直接拒絕', async () => {
  const many = await asArchive(
    Object.fromEntries([
      ['w/level.dat', level('大', '1.21')],
      ...Array.from({ length: 60 }, (_, index) => [`w/${index}.bin`, Buffer.alloc(0)] as const),
    ]),
  );
  const header = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  const forged = await readFile(many);
  for (let at = forged.indexOf(header); at >= 0; at = forged.indexOf(header, at + 1))
    if (
      forged.toString('latin1', at + 46, at + 46 + forged.readUInt16LE(at + 28)).endsWith('.bin')
    ) {
      forged.writeUInt16LE(8, at + 10);
      forged.writeUInt32LE(0xfffffff0, at + 24);
    }
  await writeFile(many, forged);
  await expect(inspectWorldSource(many)).rejects.toMatchObject({ code: 'archive-too-large' });
});
