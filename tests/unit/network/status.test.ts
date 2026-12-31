import { afterEach, describe, expect, test } from 'vitest';
import { parseJoinAddress } from '@lib/network/join-address';
import { acceptsConnections, queryStatus } from '@lib/network/status';
import { listen, listenAsMinecraft } from './fake-minecraft';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach(cleanup => cleanup()));

const track = async (server: Promise<{ port: number; close: () => void }>): Promise<number> => {
  const { port, close } = await server;
  cleanups.push(close);
  return port;
};

const status = {
  version: { name: '1.21.8', protocol: 772 },
  players: { online: 2, max: 20, sample: [{ name: '小明', id: 'a' }] },
  description: { text: '§a歡迎', extra: [{ text: '來到' }, '據點'] },
};

describe('queryStatus', () => {
  test('分段收到也能讀出人數、名單、版本與延遲', async () => {
    const port = await track(listenAsMinecraft(status));
    expect(await queryStatus('127.0.0.1', port)).toEqual({
      online: 2,
      max: 20,
      sample: [{ name: '小明', id: 'a' }],
      version: '1.21.8',
      protocol: 772,
      motd: '歡迎來到據點',
      latency: expect.any(Number),
    });
  });

  test('隱藏玩家名單且不回應 ping 的伺服器', async () => {
    const hidden = { version: status.version, players: { online: 3, max: 9 }, description: 'hi' };
    const port = await track(listenAsMinecraft(hidden, false));
    expect(await queryStatus('127.0.0.1', port)).toMatchObject({
      online: 3,
      sample: [],
      motd: 'hi',
    });
  });

  test('超過一個封包大小的回應', async () => {
    const large = { ...status, favicon: 'x'.repeat(300_000) };
    const port = await track(listenAsMinecraft(large, true, 50_000));
    expect(await queryStatus('127.0.0.1', port)).toMatchObject({ online: 2 });
  });

  test.each<[string, Parameters<typeof listen>[0]]>([
    ['不回應', () => undefined],
    ['立刻斷線', socket => socket.destroy()],
    ['不是 Minecraft', socket => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')],
    ['宣稱超大封包', socket => socket.write(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x07]))],
  ])('%s時回傳 null', async (_name, onConnection) => {
    const port = await track(listen(onConnection));
    expect(await queryStatus('127.0.0.1', port, 300)).toBeNull();
    expect(await acceptsConnections('127.0.0.1', port)).toBe(true);
  });

  test('沒有人在聽', async () => {
    const { port, close } = await listen(() => undefined);
    close();
    expect(await queryStatus('127.0.0.1', port, 3_000)).toBeNull();
    expect(await acceptsConnections('127.0.0.1', port)).toBe(false);
  });
});

describe('parseJoinAddress', () => {
  test.each([
    [' Survival.joinmc.link ', { host: 'survival.joinmc.link' }],
    ['test.craft.ply.gg:41234', { host: 'test.craft.ply.gg', port: 41_234 }],
    ['tcp://147.185.221.1:5000/', { host: '147.185.221.1', port: 5_000 }],
  ])('接受 %s', (input, expected) => {
    expect(parseJoinAddress(input)).toEqual(expected);
  });

  test.each(['', 'hello', 'a b.com', 'x.gg:0', 'x.gg:70000', 'x.gg:12:3', '999.1.1.1', 'x.gg:abc'])(
    '拒絕「%s」',
    input => {
      expect(() => parseJoinAddress(input)).toThrow(
        expect.objectContaining({ code: 'join-address-invalid' }),
      );
    },
  );
});
