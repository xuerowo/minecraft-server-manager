import { createSocket, type Socket } from 'node:dgram';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { discoverGateway } from '@lib/network/discovery';
import {
  createPortMapper,
  type PortMapper,
  type PortMapperOptions,
} from '@lib/network/port-mapper';
import { deviceDescription, FakeRouter, type FakeRouterBehaviour } from './fake-router';

const PORT = 25_565;
const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const setup = async (
  behaviour: FakeRouterBehaviour = {},
  options: PortMapperOptions = {},
): Promise<{ router: FakeRouter; mapper: PortMapper }> => {
  const router = await FakeRouter.start(behaviour);
  cleanups.push(() => router.stop());
  const mapper = createPortMapper({
    discover: () => discoverGateway(router.discovery),
    ...options,
  });
  return { router, mapper };
};

const foreign = {
  internalAddress: '192.168.1.77',
  internalPort: PORT,
  description: 'NAS',
  lease: 0,
};

describe('UPnP 開關連接埠', () => {
  test('開啟後路由器有正確的對應，關閉後移除', async () => {
    const { router, mapper } = await setup();
    expect(await mapper.readMapping(PORT)).toBe('off');
    expect(await mapper.openPort(PORT)).toBe('open');
    expect(router.mappings.get(PORT)).toEqual({
      internalAddress: '127.0.0.1',
      internalPort: PORT,
      description: 'Worldstead',
      lease: 3_600,
    });
    expect(await mapper.readMapping(PORT)).toBe('open');
    expect(await mapper.closePort(PORT)).toBe('off');
    expect(router.mappings.size).toBe(0);
  });

  test.each([
    'urn:schemas-upnp-org:service:WANIPConnection:2',
    'urn:schemas-upnp-org:service:WANPPPConnection:1',
  ])('支援 %s', async service => {
    const { mapper } = await setup({ service });
    expect(await mapper.openPort(PORT)).toBe('open');
  });

  test('只支援永久租約的路由器改用永久租約', async () => {
    const { router, mapper } = await setup({ permanentLeasesOnly: true });
    expect(await mapper.openPort(PORT)).toBe('open');
    expect(router.mappings.get(PORT)?.lease).toBe(0);
  });

  test('路由器拒絕', async () => {
    const { mapper } = await setup({ addFault: 606 });
    expect(await mapper.openPort(PORT)).toBe('refused');
  });

  test('路由器說成功卻沒有建立時不謊報', async () => {
    const { mapper } = await setup({ ignoresAdd: true });
    expect(await mapper.openPort(PORT)).toBe('refused');
  });

  test('連接埠屬於別的裝置時不覆蓋也不刪除', async () => {
    const { router, mapper } = await setup();
    router.mappings.set(PORT, foreign);
    expect(await mapper.openPort(PORT)).toBe('conflict');
    expect(await mapper.readMapping(PORT)).toBe('conflict');
    await mapper.closePort(PORT);
    await mapper.closeAllPorts();
    expect(router.mappings.get(PORT)).toBe(foreign);
  });

  test('路由器在新增時才回報衝突', async () => {
    const { mapper } = await setup({ addFault: 718, specificQueryFault: 401 });
    expect(await mapper.openPort(PORT)).toBe('conflict');
  });

  test('使用者自己設好的轉發視為已開啟，而且不會被刪除', async () => {
    const { router, mapper } = await setup();
    const manual = { ...foreign, internalAddress: '127.0.0.1', description: 'my rule' };
    router.mappings.set(PORT, manual);
    expect(await mapper.openPort(PORT)).toBe('open');
    expect(await mapper.closePort(PORT)).toBe('open');
    expect(router.mappings.get(PORT)).toBe(manual);
  });

  test('重開程式後能認出並收回上次留下的對應', async () => {
    const { router, mapper } = await setup();
    await mapper.openPort(PORT);
    const reopened = createPortMapper({ discover: () => discoverGateway(router.discovery) });
    expect(await reopened.closePort(PORT)).toBe('off');
    expect(router.mappings.size).toBe(0);
  });

  test('路由器不保存描述時，仍能收回這次建立的對應', async () => {
    const { router, mapper } = await setup({ dropsDescription: true });
    expect(await mapper.openPort(PORT)).toBe('open');
    expect(await mapper.closePort(PORT)).toBe('off');
    expect(router.mappings.size).toBe(0);
  });

  test.each([
    ['內部連接埠', { internalPort: 8_080, description: 'Worldstead' }],
    ['描述', { internalPort: PORT, description: 'Plex' }],
    ['裝置', { internalAddress: '192.168.1.77', description: 'Worldstead' }],
  ])('開啟後規則被改成別的%s，就不再當成自己的', async (_name, change) => {
    const { router, mapper } = await setup();
    await mapper.openPort(PORT);
    const replaced = { ...foreign, internalAddress: '127.0.0.1', ...change };
    router.mappings.set(PORT, replaced);
    await mapper.closePort(PORT);
    await mapper.closeAllPorts();
    expect(router.mappings.get(PORT)).toBe(replaced);
  });

  test('路由器說已刪除卻還留著時不謊報', async () => {
    const { mapper } = await setup({ ignoresRemove: true });
    await mapper.openPort(PORT);
    await expect(mapper.closePort(PORT)).rejects.toMatchObject({ code: 'port-not-closed' });
  });

  test('還在開啟就全部收回，不會漏掉', async () => {
    const { router, mapper } = await setup();
    const opening = mapper.openPort(PORT);
    await mapper.closeAllPorts();
    await opening;
    expect(router.mappings.size).toBe(0);
  });

  test('多台伺服器同時開啟，一次全部收回', async () => {
    const { router, mapper } = await setup();
    await Promise.all([PORT, PORT + 1, PORT + 2].map(mapper.openPort));
    expect(router.mappings.size).toBe(3);
    await mapper.closeAllPorts();
    expect(router.mappings.size).toBe(0);
  });

  test('連續開關時以最後一次為準', async () => {
    const { router, mapper } = await setup();
    await Promise.all([mapper.openPort(PORT), mapper.closePort(PORT), mapper.openPort(PORT)]);
    expect(router.mappings.size).toBe(1);
    await Promise.all([mapper.closePort(PORT), mapper.openPort(PORT), mapper.closePort(PORT)]);
    expect(router.mappings.size).toBe(0);
  });
});

describe('續租', () => {
  test('路由器遺失對應後自動補回，關閉後不再續租', async () => {
    const { router, mapper } = await setup({}, { renewIntervalMs: 40 });
    await mapper.openPort(PORT);
    router.mappings.clear();
    await vi.waitFor(() => expect(router.mappings.has(PORT)).toBe(true));
    await mapper.closePort(PORT);
    await delay(150);
    expect(router.mappings.size).toBe(0);
  });

  test('續租時被拒絕會通知，恢復後再通知', async () => {
    const { router, mapper } = await setup({}, { renewIntervalMs: 40, retryIntervalMs: 40 });
    const changes: string[] = [];
    mapper.onMappingChange((port, state) => changes.push(`${port} ${state}`));
    await mapper.openPort(PORT);
    router.behaviour.addFault = 501;
    await vi.waitFor(() => expect(changes).toEqual([`${PORT} refused`]));
    delete router.behaviour.addFault;
    await vi.waitFor(() => expect(changes).toEqual([`${PORT} refused`, `${PORT} open`]));
    await mapper.closePort(PORT);
  });
});

describe('找不到或沒有回應的路由器', () => {
  test('沒有路由器回應探索', async () => {
    const { mapper } = await setup({ answersSearch: false });
    expect(await mapper.openPort(PORT)).toBe('no-router');
    expect(await mapper.getExternalAddress()).toBeNull();
    expect(await mapper.closePort(PORT)).toBe('off');
  });

  test.each([
    ['不是路由器的裝置', deviceDescription('')],
    ['壞掉的描述檔', '<root><device>'],
    ['含文件類型宣告', '<!DOCTYPE x [<!ENTITY a "b">]><root/>'],
    [
      '控制位址指向別台主機',
      deviceDescription(
        '<service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>http://10.9.9.9/ctl</controlURL></service>',
      ),
    ],
  ])('忽略%s', async (_name, description) => {
    const { mapper } = await setup({ description });
    expect(await mapper.openPort(PORT)).toBe('no-router');
  });

  test('控制介面逾時', async () => {
    const { mapper } = await setup({ hangs: true });
    expect(await mapper.openPort(PORT)).toBe('no-router');
  }, 15_000);

  test('已開啟的連接埠關不掉時要說出來，路由器恢復後可再關一次', async () => {
    const first = await FakeRouter.start();
    let current = first;
    const mapper = createPortMapper({ discover: () => discoverGateway(current.discovery) });
    await mapper.openPort(PORT);
    await first.stop();
    current = await FakeRouter.start({ answersSearch: false });
    cleanups.push(() => current.stop());
    await expect(mapper.closePort(PORT)).rejects.toMatchObject({ code: 'port-not-closed' });
    current.behaviour.answersSearch = true;
    expect(await mapper.closePort(PORT)).toBe('off');
  });

  test('路由器換了位置會重新探索', async () => {
    const first = await FakeRouter.start();
    let current = first;
    const mapper = createPortMapper({ discover: () => discoverGateway(current.discovery) });
    expect(await mapper.getExternalAddress()).toBe('203.0.113.7');
    await first.stop();
    current = await FakeRouter.start({ externalAddress: '198.51.100.3' });
    cleanups.push(() => current.stop());
    expect(await mapper.getExternalAddress()).toBe('198.51.100.3');
  });
});

test('有多條對外線路時選已連線的那條', async () => {
  const { router, mapper } = await setup({ connected: { '/idle': false, '/live': true } });
  await mapper.openPort(PORT);
  expect(router.actions).toContain('/live AddPortMapping');
  expect(router.actions).not.toContain('/idle AddPortMapping');
});

test('沒有對外連線時不回報外部位址', async () => {
  const { mapper } = await setup({ externalAddress: '0.0.0.0' });
  expect(await mapper.getExternalAddress()).toBeNull();
});

describe('NAT-PMP 後備', () => {
  const startNatPmp = async (assignPort: (requested: number) => number, resultCode = 0) => {
    const socket: Socket = createSocket('udp4');
    const mapped = new Map<number, number>();
    socket.on('message', (message, sender) => {
      const opcode = message.readUInt8(1);
      const reply = Buffer.alloc(opcode === 0 ? 12 : 16);
      reply.writeUInt8(opcode + 128, 1);
      if (opcode === 0) reply.set([203, 0, 113, 8], 8);
      else {
        const internal = message.readUInt16BE(4);
        const lease = message.readUInt32BE(8);
        const external = assignPort(message.readUInt16BE(6));
        reply.writeUInt16BE(resultCode, 2);
        reply.writeUInt16BE(internal, 8);
        reply.writeUInt16BE(external, 10);
        reply.writeUInt32BE(lease, 12);
        if (resultCode === 0 && lease > 0) mapped.set(internal, external);
        if (lease === 0) mapped.delete(internal);
      }
      socket.send(reply, sender.port, sender.address);
    });
    socket.bind(0, '127.0.0.1');
    await once(socket, 'listening');
    cleanups.push(() => socket.close());
    const mapper = createPortMapper({
      discover: () =>
        discoverGateway({
          routes: [{ localAddress: '127.0.0.1', gateway: '127.0.0.1' }],
          ssdpEndpoints: [],
          natPmpPort: socket.address().port,
          windowMs: 50,
        }),
    });
    return { mapper, mapped };
  };

  test('沒有 UPnP 時用 NAT-PMP 開關', async () => {
    const { mapper, mapped } = await startNatPmp(port => port);
    expect(await mapper.getExternalAddress()).toBe('203.0.113.8');
    expect(await mapper.openPort(PORT)).toBe('open');
    expect(mapped.get(PORT)).toBe(PORT);
    expect(await mapper.readMapping(PORT)).toBe('open');
    expect(await mapper.closePort(PORT)).toBe('off');
    expect(mapped.size).toBe(0);
  });

  test('路由器給了別的連接埠就視為衝突並收回', async () => {
    const { mapper, mapped } = await startNatPmp(() => 40_000);
    expect(await mapper.openPort(PORT)).toBe('conflict');
    expect(mapped.size).toBe(0);
  });

  test('拒絕', async () => {
    const { mapper } = await startNatPmp(port => port, 2);
    expect(await mapper.openPort(PORT)).toBe('refused');
  });
});
