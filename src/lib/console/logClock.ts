const DAY_MS = 24 * 60 * 60_000;
const STAMP = /^\[(?:\S+ )?(\d{2}):(\d{2}):(\d{2})/;
const DATED = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) \[/;

export const createLogClock = (writtenAt: number): ((raw: string) => number) => {
  let latest = 0;
  return raw => {
    const dated = DATED.exec(raw);
    if (dated) {
      const [year = 0, month = 1, day, hour, minute, second] = dated.slice(1).map(Number);
      latest = new Date(year, month - 1, day, hour, minute, second).getTime();
      return latest;
    }
    const [, hour, minute, second] = STAMP.exec(raw) ?? [];
    if (hour === undefined) return latest;
    const time = new Date(writtenAt).setHours(Number(hour), Number(minute), Number(second), 0);
    latest = time > writtenAt + 60_000 ? time - DAY_MS : time;
    return latest;
  };
};
