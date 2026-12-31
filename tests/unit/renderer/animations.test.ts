import { readFileSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { expect, test } from 'vitest';

test('樣式模組引用的動畫都定義在同一個檔案，共用的動畫要經過變數', async () => {
  const lost: string[] = [];
  for await (const file of glob('src/renderer/**/*.module.css')) {
    const css = readFileSync(file, 'utf8');
    const defined = new Set([...css.matchAll(/@keyframes ([\w-]+)/g)].map(match => match[1]));
    for (const [, name] of css.matchAll(/animation(?:-name)?:\s*([\w-]+)(?=[\s;])/g))
      if (name && name !== 'none' && !defined.has(name)) lost.push(`${file}: ${name}`);
  }
  expect(lost).toEqual([]);
});
