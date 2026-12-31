const NEWLINE = 0x0a;
const LINE_LIMIT_BYTES = 256 * 1024;

export interface LineDecoder {
  push(chunk: Uint8Array): string[];
  flush(): string[];
}

export const createLineDecoder = (fallbackEncoding: string): LineDecoder => {
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const fallback = new TextDecoder(fallbackEncoding);
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;

  const decode = (bytes: Uint8Array): string => {
    try {
      return utf8.decode(bytes);
    } catch {
      return fallback.decode(bytes);
    }
  };

  const takeLine = (tail: Uint8Array): string => {
    const line = decode(pending.length === 0 ? tail : Buffer.concat([...pending, tail]));
    pending = [];
    pendingBytes = 0;
    return line.endsWith('\r') ? line.slice(0, -1) : line;
  };

  return {
    push(chunk) {
      const lines: string[] = [];
      let start = 0;
      for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
        lines.push(takeLine(chunk.subarray(start, end)));
        start = end + 1;
      }
      if (start < chunk.length) {
        pending.push(chunk.slice(start));
        pendingBytes += chunk.length - start;
        if (pendingBytes >= LINE_LIMIT_BYTES) lines.push(takeLine(new Uint8Array()));
      }
      return lines;
    },
    flush() {
      return pending.length === 0 ? [] : [takeLine(new Uint8Array())];
    },
  };
};
