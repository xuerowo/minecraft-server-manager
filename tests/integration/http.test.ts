import { expect, test } from 'vitest';
import { fetchJson } from '@lib/http';

test('Mojang 主機輪替到連不上的位址時仍能取得版本清單', async () => {
  for (let round = 0; round < 4; round++) {
    const latest = await fetchJson(
      'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
      value => (value as { latest: { release: string } }).latest.release,
    );
    expect(latest).toMatch(/^\d+\.\d+/);
  }
});
