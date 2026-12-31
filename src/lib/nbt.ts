import { gunzipSync, inflateSync } from 'node:zlib';

export type NbtValue = number | string | Buffer | NbtValue[] | NbtCompound;
export interface NbtCompound {
  [key: string]: NbtValue | undefined;
}

const END = 0;
const BYTE = 1;
const SHORT = 2;
const INT = 3;
const LONG = 4;
const FLOAT = 5;
const DOUBLE = 6;
const BYTE_ARRAY = 7;
const STRING = 8;
const LIST = 9;
const COMPOUND = 10;
const INT_ARRAY = 11;
const LONG_ARRAY = 12;

const FIXED_SIZE = [0, 1, 2, 4, 8, 4, 8];
const ELEMENT_SIZE: Partial<Record<number, number>> = {
  [BYTE_ARRAY]: 1,
  [INT_ARRAY]: 4,
  [LONG_ARRAY]: 8,
};
const NOTHING: ReadonlySet<string> = new Set();
const REPLACEMENT = '\ufffd';
const MAX_VALUES = 4_000_000;
const MAX_INFLATED = 64 * 1024 * 1024;

const decodeModifiedUtf8 = (bytes: Buffer): string => {
  const units: number[] = [];
  for (let at = 0; at < bytes.length;) {
    const first = bytes[at]!;
    if (first < 0x80) {
      units.push(first);
      at += 1;
    } else if (first < 0xe0) {
      units.push(((first & 0x1f) << 6) | (bytes[at + 1]! & 0x3f));
      at += 2;
    } else {
      units.push(((first & 0x0f) << 12) | ((bytes[at + 1]! & 0x3f) << 6) | (bytes[at + 2]! & 0x3f));
      at += 3;
    }
  }
  return units.map(unit => String.fromCharCode(unit)).join('');
};

const INTERN_SLOTS = 4096;
const INTERN_MAX_LENGTH = 64;
const interned: (string | undefined)[] = Array.from({ length: INTERN_SLOTS }, () => undefined);

const matchesAscii = (text: string, bytes: Buffer, start: number): boolean => {
  for (let index = 0; index < text.length; index++)
    if (text.charCodeAt(index) !== bytes[start + index]) return false;
  return true;
};

class NbtReader {
  private at = 0;
  private remaining = MAX_VALUES;

  constructor(
    private readonly bytes: Buffer,
    private readonly skipped: ReadonlySet<string>,
  ) {}

  root(): NbtCompound {
    if (this.tag() !== COMPOUND) throw new Error('nbt root is not a compound');
    this.at += 2 + this.bytes.readUInt16BE(this.at);
    return this.compound();
  }

  private tag(): number {
    return this.bytes.readUInt8(this.at++);
  }

  private take(length: number): Buffer {
    const end = this.at + length;
    if (length < 0 || end > this.bytes.length) throw new Error('nbt data is truncated');
    const slice = this.bytes.subarray(this.at, end);
    this.at = end;
    return slice;
  }

  private length(): number {
    const value = this.bytes.readInt32BE(this.at);
    this.at += 4;
    return value;
  }

  private text(): string {
    const length = this.bytes.readUInt16BE(this.at);
    const start = this.at + 2;
    const end = start + length;
    if (end > this.bytes.length) throw new Error('nbt data is truncated');
    this.at = end;
    if (length > INTERN_MAX_LENGTH) return this.decodeText(start, end);

    let hash = length;
    for (let index = start; index < end; index++) {
      const byte = this.bytes[index]!;
      if (byte >= 0x80) return this.decodeText(start, end);
      hash = (hash * 31 + byte) | 0;
    }
    const slot = (hash ^ (hash >>> 12)) & (INTERN_SLOTS - 1);
    const known = interned[slot];
    if (known?.length === length && matchesAscii(known, this.bytes, start)) return known;
    const text = this.bytes.toString('latin1', start, end);
    interned[slot] = text;
    return text;
  }

  private decodeText(start: number, end: number): string {
    const text = this.bytes.toString('utf8', start, end);
    return text.includes(REPLACEMENT) ? decodeModifiedUtf8(this.bytes.subarray(start, end)) : text;
  }

  private skip(type: number): void {
    if (type <= DOUBLE) this.at += FIXED_SIZE[type]!;
    else if (type === STRING) this.at += 2 + this.bytes.readUInt16BE(this.at);
    else if (type === COMPOUND) this.skipCompound();
    else if (type === LIST) this.skipList();
    else this.take(this.length() * this.elementSize(type));
  }

  private skipCompound(): void {
    for (let type = this.tag(); type !== END; type = this.tag()) {
      this.at += 2 + this.bytes.readUInt16BE(this.at);
      this.skip(type);
    }
  }

  private skipList(): void {
    const type = this.tag();
    const length = this.length();
    if (length <= 0) return;
    if (type <= DOUBLE) this.take(length * FIXED_SIZE[type]!);
    else for (let index = 0; index < length; index++) this.skip(type);
  }

  private elementSize(type: number): number {
    const size = ELEMENT_SIZE[type];
    if (size === undefined) throw new Error(`unknown nbt tag ${type}`);
    return size;
  }

  private compound(): NbtCompound {
    const result: NbtCompound = {};
    for (let type = this.tag(); type !== END; type = this.tag()) {
      const key = this.text();
      if (this.skipped.has(key)) this.skip(type);
      else result[key] = this.value(type);
    }
    return result;
  }

  private list(): NbtValue[] {
    const type = this.tag();
    const length = this.length();
    if (type === END) return [];
    const values: NbtValue[] = [];
    for (let index = 0; index < length; index++) values.push(this.value(type));
    return values;
  }

  private value(type: number): NbtValue {
    if (--this.remaining < 0) throw new Error('nbt data has too many values');
    const start = this.at;
    switch (type) {
      case BYTE:
        this.at += 1;
        return this.bytes.readInt8(start);
      case SHORT:
        this.at += 2;
        return this.bytes.readInt16BE(start);
      case INT:
        this.at += 4;
        return this.bytes.readInt32BE(start);
      case LONG:
        this.at += 8;
        return Number(this.bytes.readBigInt64BE(start));
      case FLOAT:
        this.at += 4;
        return this.bytes.readFloatBE(start);
      case DOUBLE:
        this.at += 8;
        return this.bytes.readDoubleBE(start);
      case STRING:
        return this.text();
      case LIST:
        return this.list();
      case COMPOUND:
        return this.compound();
      default: {
        const length = this.length();
        return this.take(length * this.elementSize(type));
      }
    }
  }
}

export const parseNbt = (bytes: Buffer, skippedKeys: ReadonlySet<string> = NOTHING): NbtCompound =>
  new NbtReader(bytes, skippedKeys).root();

export const parseCompressedNbt = (bytes: Buffer): NbtCompound => {
  const limit = { maxOutputLength: MAX_INFLATED };
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return parseNbt(gunzipSync(bytes, limit));
  if (bytes[0] === 0x78) return parseNbt(inflateSync(bytes, limit));
  return parseNbt(bytes);
};

export const asCompound = (value: NbtValue | undefined): NbtCompound | undefined =>
  typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value) ? value : undefined;

export const asList = (value: NbtValue | undefined): NbtValue[] | undefined =>
  Array.isArray(value) ? value : undefined;

export const asBytes = (value: NbtValue | undefined): Buffer | undefined =>
  Buffer.isBuffer(value) ? value : undefined;

export const asNumber = (value: NbtValue | undefined): number | undefined =>
  typeof value === 'number' ? value : undefined;

export const asString = (value: NbtValue | undefined): string | undefined =>
  typeof value === 'string' ? value : undefined;
