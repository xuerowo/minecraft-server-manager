interface ParsedVersion {
  parts: number[];
  wildcard: boolean;
  prerelease: string[] | undefined;
}

const VERSION = /^v?(\d+(?:\.\d+)*)(\.[xX*])?(?:-([^+]*))?(?:\+.*)?$/;

const parseVersion = (text: string): ParsedVersion | undefined => {
  const match = VERSION.exec(text);
  if (!match?.[1]) return undefined;
  return {
    parts: match[1].split('.').map(Number),
    wildcard: match[2] !== undefined,
    prerelease: match[3]?.split('.'),
  };
};

const compareIdentifiers = (a: string, b: string): number => {
  const numeric = /^\d+$/;
  if (numeric.test(a) && numeric.test(b)) return Number(a) - Number(b);
  if (numeric.test(a) !== numeric.test(b)) return numeric.test(a) ? -1 : 1;
  return a < b ? -1 : Number(a > b);
};

const comparePrerelease = (a: string[] | undefined, b: string[] | undefined): number => {
  if (!a || !b) return Number(!a) - Number(!b);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const left = a[index];
    const right = b[index];
    if (left === undefined || right === undefined) return left === undefined ? -1 : 1;
    const order = compareIdentifiers(left, right);
    if (order !== 0) return order;
  }
  return 0;
};

const compareVersions = (a: ParsedVersion, b: ParsedVersion): number => {
  for (let index = 0; index < Math.max(a.parts.length, b.parts.length); index++) {
    const order = (a.parts[index] ?? 0) - (b.parts[index] ?? 0);
    if (order !== 0) return order;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
};

const samePrefix = (a: ParsedVersion, b: ParsedVersion, length: number): boolean =>
  Array.from({ length }, (_, index) => index).every(
    index => (a.parts[index] ?? 0) === (b.parts[index] ?? 0),
  );

const matchesTerm = (version: string, term: string): boolean => {
  if (term === '*' || term === '') return true;
  const [, operator = '=', target = ''] = /^(>=|<=|>|<|=|~|\^)?(.*)$/.exec(term) ?? [];
  const actual = parseVersion(version);
  const wanted = parseVersion(target);
  if (!actual || !wanted) return true;
  if (wanted.wildcard) return samePrefix(actual, wanted, wanted.parts.length);
  const order = compareVersions(actual, wanted);
  switch (operator) {
    case '>=':
      return order >= 0;
    case '<=':
      return order <= 0;
    case '>':
      return order > 0;
    case '<':
      return order < 0;
    case '~':
      return order >= 0 && samePrefix(actual, wanted, 2);
    case '^':
      return order >= 0 && samePrefix(actual, wanted, 1);
    default:
      return order === 0;
  }
};

export const matchesAny = (version: string, alternatives: readonly string[]): boolean =>
  alternatives.some(range =>
    range
      .trim()
      .replace(/([<>=~^])\s+/g, '$1')
      .split(/\s+/)
      .every(term => matchesTerm(version, term)),
  );

export const normalizeGameVersion = (version: string): string =>
  version
    .replace(/-rc-?(\d+)$/, '-rc.$1')
    .replace(/-pre-?(\d+)$/, '-beta.$1')
    .replace(/-snapshot-?(\d+)$/, '-alpha.$1');
