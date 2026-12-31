import { readFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { composeFace, FaceStore, type Bitmap } from '@lib/faces';
import { exists } from '@lib/files';
import { fetchBytes } from '@lib/http';
import { AppError } from '@shared/errors';
import { temporaryDirectory, writeTree } from '../../helpers/temp';

vi.mock('@lib/http', () => ({ fetchBytes: vi.fn() }));

const ALEX = '3f2a9c14-5b7e-4d60-9a81-c0de00000001';
const NOOR = 'e642f45c-2176-4811-9985-73b0381d794b';
const SKIN_URL = 'http://textures.minecraft.net/texture/abc123';

type Color = [number, number, number, number];

const paint = (height: number, areas: [number, number, number, number, Color][]): Bitmap => {
  const pixels = new Uint8Array(64 * height * 4);
  for (const [left, top, width, tall, color] of areas)
    for (let y = top; y < top + tall; y++)
      for (let x = left; x < left + width; x++) pixels.set(color, (y * 64 + x) * 4);
  return { width: 64, height, pixels };
};

const SKIN = paint(64, [
  [8, 8, 8, 8, [10, 20, 30, 255]],
  [40, 8, 8, 1, [200, 100, 50, 255]],
]);

const pixel = (bitmap: Bitmap, x: number, y: number): number[] => [
  ...bitmap.pixels.subarray((y * bitmap.width + x) * 4, (y * bitmap.width + x) * 4 + 4),
];

const profile = (url: string | null): Buffer => {
  const textures = { textures: url === null ? {} : { SKIN: { url } } };
  const value = Buffer.from(JSON.stringify(textures)).toString('base64');
  return Buffer.from(JSON.stringify({ properties: [{ name: 'textures', value }] }));
};

const codec = {
  decode: () => SKIN,
  encode: ({ pixels }: Bitmap) => Buffer.from(pixels),
};

const answer = (reply: (url: string) => Buffer): void => {
  vi.mocked(fetchBytes).mockImplementation(url =>
    Promise.resolve().then(() => (url.includes('/texture/') ? Buffer.from('png') : reply(url))),
  );
};

const calls = (): string[] => vi.mocked(fetchBytes).mock.calls.map(([url]) => url);

beforeEach(() => {
  vi.mocked(fetchBytes).mockReset();
});

test('臉部疊上帽子層，沒有帽子的地方保留原本的臉', () => {
  const face = composeFace(SKIN);
  expect([face.width, face.height]).toEqual([8, 8]);
  expect(pixel(face, 0, 0)).toEqual([200, 100, 50, 255]);
  expect(pixel(face, 0, 1)).toEqual([10, 20, 30, 255]);
});

test('半透明的帽子會和臉混色', () => {
  const skin = paint(64, [
    [8, 8, 8, 8, [100, 100, 100, 255]],
    [40, 8, 8, 8, [51, 0, 0, 51]],
  ]);
  expect(pixel(composeFace(skin), 0, 0)).toEqual([131, 80, 80, 255]);
});

test('舊格式的帽子層整片不透明時不算帽子，和遊戲裡一樣', () => {
  const solid = paint(32, [
    [8, 8, 8, 8, [10, 20, 30, 255]],
    [32, 0, 32, 32, [0, 0, 0, 255]],
  ]);
  expect(pixel(composeFace(solid), 3, 3)).toEqual([10, 20, 30, 255]);
});

test('同時要好幾次也只下載一次，之後直接用本機的', async () => {
  answer(() => profile(SKIN_URL));
  const store = new FaceStore(await temporaryDirectory(), codec);
  const [first, second] = await Promise.all([store.file(ALEX), store.file(ALEX.toUpperCase())]);
  expect(first).toBe(second);
  expect([...(await readFile(first!)).subarray(0, 4)]).toEqual([200, 100, 50, 255]);
  await store.file(ALEX);
  expect(calls()).toEqual([
    `https://sessionserver.mojang.com/session/minecraft/profile/${ALEX.replaceAll('-', '')}`,
    'https://textures.minecraft.net/texture/abc123',
  ]);
});

test('離線帳號和不是帳號編號的內容不會送出去', async () => {
  const store = new FaceStore(await temporaryDirectory(), codec);
  for (const id of ['', '../settings', 'b178680d-6862-3890-a0a2-66f611c91449'])
    expect(await store.file(id)).toBeNull();
  expect(calls()).toEqual([]);
});

test('連不上時先停一下，不會每位玩家都卡一次，恢復後又抓得到', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());
  answer(() => {
    throw new AppError('offline', { host: 'sessionserver.mojang.com' });
  });
  const store = new FaceStore(await temporaryDirectory(), codec);
  expect(await store.file(ALEX)).toBeNull();
  expect(await store.file(NOOR)).toBeNull();
  expect(calls()).toHaveLength(1);

  answer(() => profile(SKIN_URL));
  expect(await store.file(NOOR)).toBeNull();
  vi.setSystemTime(Date.now() + 61_000);
  expect(await store.file(NOOR)).not.toBeNull();
});

test('某位玩家的資料有問題時，不影響其他玩家', async () => {
  answer(url =>
    url.endsWith(ALEX.replaceAll('-', ''))
      ? profile('http://example.com/texture/abc123')
      : profile(SKIN_URL),
  );
  const store = new FaceStore(await temporaryDirectory(), codec);
  const [strange, normal] = await Promise.all([store.file(ALEX), store.file(NOOR)]);
  expect(strange).toBeNull();
  expect(normal).not.toBeNull();
  expect(calls().some(url => url.includes('example.com'))).toBe(false);
});

test('過期的頭像先照用，更新失敗也不會不見', async () => {
  const directory = await temporaryDirectory();
  await writeTree(directory, { [`${ALEX}.png`]: 'old' });
  const path = join(directory, `${ALEX}.png`);
  await utimes(path, new Date(0), new Date(0));
  answer(() => {
    throw new AppError('offline', { host: 'sessionserver.mojang.com' });
  });
  const offline = new FaceStore(directory, codec);
  expect(await offline.file(ALEX)).toBe(path);
  await vi.waitFor(() => expect(calls()).toHaveLength(1));
  expect(await readFile(path, 'utf8')).toBe('old');

  answer(() => profile(SKIN_URL));
  expect(await new FaceStore(directory, codec).file(ALEX)).toBe(path);
  await vi.waitFor(async () => expect((await readFile(path)).length).toBe(256));

  await utimes(path, new Date(0), new Date(0));
  answer(() => profile(null));
  expect(await new FaceStore(directory, codec).file(ALEX)).toBe(path);
  await vi.waitFor(async () => expect(await exists(path)).toBe(false));
});

test('有人下載很慢時，其他人接著用空出來的名額；逾時只影響那個人', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  onTestFinished(() => void vi.restoreAllMocks());
  vi.mocked(fetchBytes).mockImplementation((url, _limit, options) => {
    if (url.endsWith(ALEX.replaceAll('-', '')))
      return new Promise((_resolve, reject) =>
        options?.signal?.addEventListener('abort', () => reject(new AppError('cancelled'))),
      );
    return Promise.resolve(url.includes('/texture/') ? Buffer.from('png') : profile(SKIN_URL));
  });
  const store = new FaceStore(await temporaryDirectory(), codec);
  const slow = store.file(ALEX);
  await vi.waitFor(() => expect(calls()).toHaveLength(1));
  const others = Array.from({ length: 12 }, (_, index) =>
    store.file(`00000000-0000-4000-8000-${String(index).padStart(12, '0')}`),
  );
  expect(await Promise.all(others)).not.toContain(null);
  deadline.abort();
  expect(await slow).toBeNull();
  expect(await store.file(NOOR)).not.toBeNull();

  answer(() => profile(SKIN_URL));
  expect(await store.file(ALEX)).toBeNull();
  vi.setSystemTime(Date.now() + 61_000);
  expect(await store.file(ALEX)).not.toBeNull();
});

test('官方回傳看不懂的網址時，原本的頭像留著', async () => {
  const directory = await temporaryDirectory();
  await writeTree(directory, { [`${ALEX}.png`]: 'old' });
  const path = join(directory, `${ALEX}.png`);
  await utimes(path, new Date(0), new Date(0));
  answer(url =>
    profile(url.endsWith(ALEX.replaceAll('-', '')) ? 'http://example.com/a' : SKIN_URL),
  );
  const store = new FaceStore(directory, codec);
  for (let round = 0; round < 3; round++) {
    await store.file(ALEX);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  expect(calls()).toHaveLength(1);
  expect(await readFile(path, 'utf8')).toBe('old');
});
