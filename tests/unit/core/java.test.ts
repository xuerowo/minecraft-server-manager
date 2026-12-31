import { afterEach, expect, test, vi } from 'vitest';
import { join } from 'node:path';
import { JavaStore } from '@lib/java';
import * as http from '@lib/http';
import { exists } from '@lib/files';
import { AppError } from '@shared/errors';
import { temporaryDirectory } from '../../helpers/temp';

afterEach(() => void vi.restoreAllMocks());

test('兩台伺服器等同一份 Java 時，一台取消不會害另一台，全部取消才停止下載', async () => {
  const root = await temporaryDirectory();
  vi.spyOn(http, 'fetchJson').mockResolvedValue([
    {
      release_name: 'x',
      binary: { package: { link: 'https://example.com/x', checksum: '', size: 10, name: 'x' } },
    },
  ]);
  let fail: (error: Error) => void = () => undefined;
  const downloads: http.DownloadOptions[] = [];
  vi.spyOn(http, 'downloadFile').mockImplementation((_url, _path, options = {}) => {
    downloads.push(options);
    return new Promise((_resolve, reject) => {
      fail = reject;
      options.signal?.addEventListener('abort', () => reject(new AppError('cancelled')));
    });
  });
  const store = new JavaStore(root);
  const [first, second] = [new AbortController(), new AbortController()];
  const seen: string[] = [];
  const waits = [first, second].map((controller, index) =>
    store
      .ensure(21, (_step, done) => seen.push(`${index}:${done}`), controller.signal)
      .then(
        () => 'ok',
        (error: unknown) => (error instanceof AppError ? error.code : 'other'),
      ),
  );
  await expect.poll(() => downloads.length).toBe(1);
  downloads[0]?.onProgress?.(4, 10);
  first.abort();
  await expect(waits[0]).resolves.toBe('cancelled');
  downloads[0]?.onProgress?.(5, 10);
  expect(seen).toEqual(['0:4', '1:4', '1:5']);
  expect(downloads[0]?.signal?.aborted).toBe(false);
  second.abort();
  await expect(waits[1]).resolves.toBe('cancelled');
  expect(downloads[0]?.signal?.aborted).toBe(true);
  fail(new Error('late'));
  await expect.poll(() => exists(join(root, '21'))).toBe(false);
});
