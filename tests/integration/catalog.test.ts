import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { listVersions, resolveServer } from '@lib/catalog';
import { identifyJar } from '@lib/detect';
import { downloadFile } from '@lib/http';
import { JavaStore } from '@lib/java';

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'worldstead-'));
});
afterAll(() => rm(directory, { recursive: true, force: true }));

describe.concurrent('版本來源', () => {
  test.each(['vanilla', 'paper', 'fabric'] as const)('%s：最新版能下載、驗證並辨識', async kind => {
    const versions = await listVersions(kind);
    const version = versions[0]!.id;
    const download = await resolveServer(kind, version);
    const file = join(directory, `${kind}.jar`);
    await downloadFile(download.url, file, download.verification);
    expect(await identifyJar(file)).toMatchObject({ kind, version });
    expect(download.javaMajor).toBeGreaterThanOrEqual(25);
  });

  test('舊版原版的 Java 需求正確', async () => {
    expect((await resolveServer('vanilla', '1.8.9')).javaMajor).toBe(8);
    expect((await resolveServer('vanilla', '1.16.5')).javaMajor).toBe(8);
    expect((await resolveServer('vanilla', '1.17.1')).javaMajor).toBe(16);
  });

  test('下載並驗證 Java 8', async () => {
    const store = new JavaStore(join(directory, 'java'));
    const [first, second] = await Promise.all([store.ensure(8), store.ensure(8)]);
    expect(first).toEqual(second);
    expect(first.major).toBe(8);
    expect(await store.installed()).toEqual([8]);
  });
});
