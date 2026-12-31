const parts = (version: string): number[] =>
  version.split(/[.-]/).map(part => Number.parseInt(part, 10) || 0);

export const isReleaseId = (version: string): boolean => /^\d+\.\d+(\.\d+)?$/.test(version);

export const compareVersions = (a: string, b: string): number => {
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
};

export const atLeast = (version: string, minimum: string): boolean =>
  compareVersions(version, minimum) >= 0;

const JAVA_BY_VERSION: [string, number][] = [
  ['26.1', 25],
  ['1.20.5', 21],
  ['1.18', 17],
  ['1.17', 16],
  ['0', 8],
];

export const minimumJava = (version: string): number =>
  JAVA_BY_VERSION.find(([since]) => atLeast(version, since))?.[1] ?? 8;

const DISTRIBUTED_JAVA = [8, 11, 17, 21, 25];

export const recommendedJava = (required: number): number =>
  DISTRIBUTED_JAVA.find(major => major >= required) ?? required;
