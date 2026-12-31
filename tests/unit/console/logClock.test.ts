import { expect, test } from 'vitest';
import { createLogClock } from '@lib/console';

test('用日誌檔的寫入時間補上每行的日期，跨日的行算前一天', () => {
  const written = new Date(2026, 11, 31, 0, 5, 0).getTime();
  const timeOf = createLogClock(written);
  expect(timeOf('[23:59:58] [Server thread/INFO]: a')).toBe(
    new Date(2026, 11, 30, 23, 59, 58).getTime(),
  );
  expect(timeOf('\tat some.stack.Trace')).toBe(new Date(2026, 11, 30, 23, 59, 58).getTime());
  expect(timeOf('[00:04:59 INFO]: b')).toBe(new Date(2026, 11, 31, 0, 4, 59).getTime());
});
