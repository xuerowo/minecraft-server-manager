import { expect, test } from 'vitest';
import { listsTunnelProgram } from '@lib/network/tunnel';
import { childText, findAll, parseXml } from '@lib/network/xml';
import { dictionaries } from '@shared/i18n';

const leaves = (node: unknown, path = ''): [string, string][] =>
  typeof node === 'string'
    ? [[path, node]]
    : Object.entries(node as object).flatMap(([key, value]) => leaves(value, `${path}.${key}`));

test('三種語言的說明都有內容，參數一致', () => {
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  const [reference = [], ...others] = Object.values(dictionaries).map(({ network }) =>
    leaves(network),
  );
  expect(reference.length).toBeGreaterThan(50);
  for (const translated of others) {
    expect(translated.map(([path]) => path)).toEqual(reference.map(([path]) => path));
    translated.forEach(([path, text], index) => {
      expect(text.trim(), path).not.toBe('');
      expect(placeholders(text), path).toEqual(placeholders(reference[index]?.[1] ?? ''));
    });
  }
});

test('從工作清單認出 playit', () => {
  expect(listsTunnelProgram('"java.exe","1"\r\n"playitd.exe","4242","Services"')).toBe(true);
  expect(listsTunnelProgram('"notplayit.exe","1"\r\n"java.exe","2"')).toBe(false);
});

test('解析帶前綴、實體、CDATA 與引號內角括號的 XML', () => {
  const root = parseXml(
    '<?xml version="1.0"?><a:r x="1>2"><!-- <b> --><n>A &amp; &#x4e2d;&#25991;</n><c><![CDATA[<raw>]]></c><e/><n>two</n></a:r>',
  );
  expect(root.name).toBe('r');
  expect(findAll(root, 'n').map(node => node.text)).toEqual(['A & 中文', 'two']);
  expect(childText(root, 'c')).toBe('<raw>');
});

test.each(['', 'plain', '<a>', '<a></b>', '<a', '</a>', '<!DOCTYPE a><a/>', '<a>'.repeat(40)])(
  '拒絕不完整或危險的 XML：%s',
  source => {
    expect(() => parseXml(source)).toThrow(SyntaxError);
  },
);
