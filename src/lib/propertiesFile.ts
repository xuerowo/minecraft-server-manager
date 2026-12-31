import { isUtf8 } from 'node:buffer';
import { join } from 'node:path';
import { readTextIfExists, writeFileAtomic } from './files';

type Line =
  { kind: 'entry'; key: string; value: string; raw: string } | { kind: 'other'; raw: string };

const unescape = (text: string): string =>
  text.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_match, code: string) => {
    if (code.length === 5) return String.fromCharCode(Number.parseInt(code.slice(1), 16));
    return { n: '\n', r: '\r', t: '\t', f: '\f' }[code] ?? code;
  });

const escapeForeign = (text: string): string =>
  text.replace(/[^\x20-\x7e]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

const escapeValue = (text: string): string =>
  escapeForeign(
    text
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t')
      .replace(/^ /, '\\ '),
  );

const escapeKey = (key: string): string => key.replace(/[\\ :=]/g, match => `\\${match}`);

const isRemark = (raw: string): boolean => /^\s*([#!].*)?$/.test(raw);
const continues = (raw: string): boolean => /(?:^|[^\\])(?:\\\\)*\\$/.test(raw);

const joinContinued = (lines: string[], newline: string): string[] => {
  const joined: string[] = [];
  let open = false;
  for (const line of lines) {
    if (open) joined.push(joined.pop() + newline + line);
    else joined.push(line);
    open = (open || !isRemark(line)) && continues(line);
  }
  return joined;
};

const parseLine = (raw: string): Line => {
  if (isRemark(raw)) return { kind: 'other', raw };
  const whole = raw.replace(/\\\r?\n\s*/g, '');
  const match = /^\s*((?:\\.|[^\\\s=:])*)(?:\s*[=:]\s*|\s+|$)(.*)$/s.exec(whole);
  if (!match?.[1]) return { kind: 'other', raw };
  return { kind: 'entry', key: unescape(match[1]), value: unescape(match[2] ?? ''), raw };
};

export class PropertiesFile {
  private constructor(
    private lines: Line[],
    private readonly newline: string,
  ) {}

  static parse(text: string): PropertiesFile {
    const newline = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/);
    return new PropertiesFile(joinContinued(lines, newline).map(parseLine), newline);
  }

  get(key: string): string | undefined {
    const line = this.lines.findLast(entry => entry.kind === 'entry' && entry.key === key);
    return line?.kind === 'entry' ? line.value : undefined;
  }

  entries(): Record<string, string> {
    return Object.fromEntries(
      this.lines.flatMap(line => (line.kind === 'entry' ? [[line.key, line.value]] : [])),
    );
  }

  set(key: string, value: string): void {
    if (this.get(key) === value) return;
    const line: Line = {
      kind: 'entry',
      key,
      value,
      raw: `${escapeKey(key)}=${escapeValue(value)}`,
    };
    const index = this.lines.findLastIndex(entry => entry.kind === 'entry' && entry.key === key);
    if (index === -1) this.lines.push(line);
    else this.lines[index] = line;
  }

  makePortable(): boolean {
    const portable = this.lines.map(line =>
      line.kind === 'entry' && /[^\0-\x7e]/.test(line.raw)
        ? { ...line, raw: `${escapeForeign(escapeKey(line.key))}=${escapeValue(line.value)}` }
        : line,
    );
    const changed = portable.some((line, index) => line !== this.lines[index]);
    this.lines = portable;
    return changed;
  }

  toString(): string {
    return this.lines.map(line => line.raw).join(this.newline) + this.newline;
  }
}

const decode = (text: string): string => {
  const bytes = Buffer.from(text, 'latin1');
  return isUtf8(bytes) ? bytes.toString('utf8') : text;
};

const fileIn = (serverDir: string): string => join(serverDir, 'server.properties');

export const readProperties = async (serverDir: string): Promise<PropertiesFile> =>
  PropertiesFile.parse(decode((await readTextIfExists(fileIn(serverDir), 'latin1')) ?? ''));

export const makePropertiesPortable = async (serverDir: string): Promise<void> => {
  const file = await readProperties(serverDir);
  if (file.makePortable()) await writeFileAtomic(fileIn(serverDir), file.toString());
};

export const updateProperties = async (
  serverDir: string,
  changes: Record<string, string>,
): Promise<void> => {
  const file = await readProperties(serverDir);
  for (const [key, value] of Object.entries(changes)) file.set(key, value);
  file.makePortable();
  await writeFileAtomic(fileIn(serverDir), file.toString());
};
