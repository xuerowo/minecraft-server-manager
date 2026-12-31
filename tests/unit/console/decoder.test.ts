import { describe, expect, it } from 'vitest';
import { createLineDecoder } from '@lib/console';

const BIG5_ERROR = Uint8Array.from([0xbf, 0xf9, 0xbb, 0x7e]);
const utf8 = (text: string) => new TextEncoder().encode(text);

describe('createLineDecoder', () => {
  it('decodes UTF-8 and the system code page in the same stream', () => {
    const decoder = createLineDecoder('big5');
    const lines = [
      ...decoder.push(utf8('錯誤\n')),
      ...decoder.push(BIG5_ERROR),
      ...decoder.push(utf8('\n')),
    ];
    expect(lines).toEqual(['錯誤', '錯誤']);
  });

  it('keeps characters split between chunks', () => {
    const bytes = utf8('中文\r\nnext\n');
    const decoder = createLineDecoder('big5');
    const lines = [...bytes].flatMap(byte => decoder.push(Uint8Array.of(byte)));
    expect(lines.map(line => line.replace('\r', ''))).toEqual(['中文', 'next']);
  });

  it('returns an unfinished last line when flushed', () => {
    const decoder = createLineDecoder('big5');
    expect(decoder.push(utf8('one\ntwo'))).toEqual(['one']);
    expect(decoder.flush()).toEqual(['two']);
    expect(decoder.flush()).toEqual([]);
  });
});
