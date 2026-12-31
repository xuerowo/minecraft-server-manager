import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';
import {
  checkFromOutside,
  mcsrvstat,
  mcstatus,
  type ExternalCheckRequest,
  type ExternalProvider,
} from '@lib/network/external-check';

interface Reply {
  online: boolean;
  age?: number;
  expiresIn?: number;
  max?: number;
  version?: string;
}

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

const provider = async (replies: (Reply | 'broken')[]) => {
  let asked = 0;
  const server = createServer((_request, response) => {
    const reply = replies[Math.min(asked++, replies.length - 1)];
    response.statusCode = reply === 'broken' ? 404 : 200;
    response.end(JSON.stringify(reply));
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const definition: ExternalProvider = {
    url: () => `http://127.0.0.1:${port}/`,
    parse: body => ({ age: 0, expiresIn: 0, max: 20, version: '1.21.8', ...(body as Reply) }),
  };
  return { definition, asked: () => asked };
};

const check = async (
  primary: (Reply | 'broken')[],
  backup: (Reply | 'broken')[],
  extra: Partial<ExternalCheckRequest> = {},
) => {
  const [first, second] = await Promise.all([provider(primary), provider(backup)]);
  const verdict = await checkFromOutside({
    host: '203.0.113.1',
    port: 25_565,
    expected: { max: 20, version: '1.21.8', motd: 'hi' },
    providers: [first.definition, second.definition],
    ...extra,
  });
  return [verdict, first.asked(), second.asked()];
};

const up = { online: true };
const down = { online: false };
const staleDown = { online: false, age: 40_000, expiresIn: -1_400 };

test('主要服務說連得到就不再打擾備援', async () => {
  expect(await check([up], [down])).toEqual(['online', 1, 0]);
});

test('主要服務說連不到時由備援覆核', async () => {
  expect(await check([down], [up])).toEqual(['online', 1, 1]);
  expect(await check([down], [down])).toEqual(['offline', 1, 1]);
});

test('備援的舊快取不能推翻主要服務的新結果', async () => {
  expect(await check([down], [{ online: true, age: 200_000 }])).toEqual(['offline', 1, 1]);
});

test('主要服務故障時用備援', async () => {
  expect(await check(['broken'], [up])).toEqual(['online', 1, 1]);
  expect(await check(['broken'], ['broken'])).toEqual(['unavailable', 1, 1]);
});

test('連不到的結果都是舊快取時，等過期後重問', async () => {
  expect(await check([staleDown, up], [staleDown])).toEqual(['online', 2, 1]);
  expect(await check([staleDown, down], [staleDown])).toEqual(['offline', 2, 1]);
});

test('只剩要等很久的舊快取時承認無法判斷', async () => {
  const longStale = { online: false, age: 40_000, expiresIn: 260_000 };
  expect(await check(['broken'], [longStale])).toEqual(['unavailable', 1, 1]);
});

test('設定改變前的連得到結果不採用', async () => {
  const before = { online: true, age: 30_000, expiresIn: -1_400 };
  expect(await check([before], [down])).toEqual(['online', 1, 0]);
  expect(await check([before], [down], { changedAt: Date.now() - 10_000 })).toEqual([
    'offline',
    1,
    1,
  ]);
});

test('同一個公開位址上別人的伺服器不算數', async () => {
  const stranger = { online: true, max: 100, version: '1.8.9' };
  expect(await check([stranger], [stranger])).toEqual(['offline', 1, 1]);
});

test('可以取消', async () => {
  await expect(check([up], [up], { signal: AbortSignal.abort() })).rejects.toMatchObject({
    code: 'cancelled',
  });
});

test('讀懂兩家服務的實際格式', () => {
  expect(
    mcstatus.parse(
      { online: false, retrieved_at: 1_000, expires_at: 61_000, srv_record: null },
      11_000,
    ),
  ).toEqual({ online: false, age: 10_000, expiresIn: 50_000 });
  expect(
    mcsrvstat.parse(
      {
        online: true,
        debug: { cachetime: 1, cacheexpire: 301 },
        version: '1.21.8',
        players: { online: 0, max: 20 },
        motd: { raw: ['§aA', 'B'] },
      },
      11_000,
    ),
  ).toEqual({
    online: true,
    age: 10_000,
    expiresIn: 290_000,
    max: 20,
    version: '1.21.8',
    motd: '§aA\nB',
  });
});
