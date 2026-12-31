const TOKEN = /[^\s[\]()<>:,|»›]+/gu;
const PLAYER_NAME = /^[^\s[\]()<>:,|»›]{1,24}$/u;
const SUFFIX = /^\s*(?:\[[^\]]*\]|\([^)]*\))?\s*$/;

export interface Roster {
  enter(name: string): void;
  has(name: string): boolean;
  findKnown(displayName: string): string | undefined;
  find(displayName: string): string | undefined;
}

export const createRoster = (): Roster => {
  const known = new Set<string>();

  const findKnown = (displayName: string): string | undefined => {
    if (known.has(displayName)) return displayName;
    for (const match of displayName.matchAll(TOKEN)) {
      if (!known.has(match[0])) continue;
      return SUFFIX.test(displayName.slice(match.index + match[0].length)) ? match[0] : undefined;
    }
    return undefined;
  };

  return {
    enter: name => void known.add(name),
    has: name => known.has(name),
    findKnown,
    find: displayName =>
      findKnown(displayName) ?? (PLAYER_NAME.test(displayName) ? displayName : undefined),
  };
};
