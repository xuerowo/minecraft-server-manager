import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { BackupStore, createBackup } from '@lib/backup';
import { META_DIR } from '@lib/layout';
import { recoverInterruptedSwap } from '@lib/swap';
import { withZip } from '@lib/zip';
import { buildGuard } from '../helpers/guard';
import { readTree, temporaryDirectory, writeTree } from '../helpers/temp';

const ROUNDS = 40;

const stateOf = (label: string): Record<string, string> => ({
  'server.jar': 'jar',
  'server.properties': `level-name=world\nmotd=${label}\n`,
  'ops.json': `["${label}"]`,
  'world/level.dat': label,
  ...Object.fromEntries(
    Array.from({ length: 60 }, (_, index) => [
      `world/region/r.${index}.0.mca`,
      `${label}${index}`.repeat(4_000),
    ]),
  ),
  [`world/data/only-${label}.dat`]: label,
});

test('備份與還原途中任何時刻斷電，重開後世界一定是完整的舊狀態或新狀態', async () => {
  const { directory: built } = await buildGuard('power-loss');
  const root = await temporaryDirectory();
  const directory = join(root, 'servers', 'a');
  const store = new BackupStore(join(root, 'backups'));
  const states = [stateOf('first'), stateOf('second')];
  const archives: string[] = [];
  for (const state of states) {
    const source = join(root, `source-${archives.length}`);
    await writeTree(source, state);
    archives.push(
      await createBackup(
        join(root, 'originals'),
        {
          id: `s${archives.length}`,
          key: 'key',
          name: 's',
          directory: source,
          worldName: 'world',
          version: '1.20.1',
          kind: 'vanilla',
          jar: null,
        },
        'manual',
      ),
    );
  }
  await writeTree(directory, states[0] ?? {});

  const outcomes = new Set<string>();
  for (let round = 0; round < ROUNDS; round++) {
    const child = spawn(process.execPath, [
      join(built, 'restorer.js'),
      directory,
      store.directory,
      ...archives,
    ]);
    let complaint = '';
    child.stderr.on('data', (chunk: Buffer) => (complaint += chunk.toString()));
    await once(child.stdout, 'data');
    await new Promise(resolve => setTimeout(resolve, Math.random() * 400));
    if (round % 2 === 0) {
      const deadline = Date.now() + 5_000;
      while (!existsSync(join(directory, META_DIR, 'swap.json')) && Date.now() < deadline)
        await new Promise(resolve => setImmediate(resolve));
    }
    expect(complaint).toBe('');
    child.kill('SIGKILL');
    await once(child, 'close');

    outcomes.add(await recoverInterruptedSwap(directory));
    const { [`${META_DIR}/server.json`]: _meta, ...found } = await readTree(directory);
    expect(states).toContainEqual(found);
    await store.sweep();
    const kept = await store.list({ id: 'a', key: 'key-a', name: 'a' });
    expect(kept.some(info => info.damaged)).toBe(false);
    for (const { id } of kept.slice(0, 2)) await withZip(id, zip => zip.verify());
    expect((await readdir(join(store.directory, 'a'))).every(name => name.endsWith('.zip'))).toBe(
      true,
    );
  }
  expect(outcomes).toContain('rolled-back');
}, 300_000);
