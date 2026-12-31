import { createSocket, type Socket } from 'node:dgram';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DiscoveryOptions } from '@lib/network/discovery';

export interface FakeMapping {
  internalAddress: string;
  internalPort: number;
  description: string;
  lease: number;
}

export interface FakeRouterBehaviour {
  answersSearch?: boolean;
  description?: string;
  addFault?: number;
  permanentLeasesOnly?: boolean;
  ignoresAdd?: boolean;
  removeFault?: number;
  ignoresRemove?: boolean;
  dropsDescription?: boolean;
  specificQueryFault?: number;
  hangs?: boolean;
  externalAddress?: string;
  service?: string;
  connected?: Record<string, boolean>;
}

const LOOPBACK = '127.0.0.1';
const IP_SERVICE = 'urn:schemas-upnp-org:service:WANIPConnection:1';

const serviceXml = (type: string, path: string): string =>
  `<service><serviceType>${type}</serviceType><controlURL>${path}</controlURL></service>`;

export const deviceDescription = (services: string): string => `<?xml version="1.0"?>
<!-- fake --><root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType>
<friendlyName>Router &amp; Co &lt;1&gt;</friendlyName>
<serviceList>${serviceXml('urn:schemas-upnp-org:service:Layer3Forwarding:1', '/l3')}</serviceList>
<deviceList><device><deviceList><device><serviceList>${services}</serviceList></device></deviceList></device></deviceList>
</device></root>`;

const field = (body: string, name: string): string =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1] ?? '';

const envelope = (content: string): string =>
  `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${content}</s:Body></s:Envelope>`;

const readBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};

export class FakeRouter {
  readonly mappings = new Map<number, FakeMapping>();
  readonly actions: string[] = [];
  private readonly http = createServer((request, response) => void this.handle(request, response));
  private readonly ssdp: Socket = createSocket('udp4');

  private constructor(readonly behaviour: FakeRouterBehaviour) {}

  static async start(behaviour: FakeRouterBehaviour = {}): Promise<FakeRouter> {
    const router = new FakeRouter(behaviour);
    router.http.listen(0, LOOPBACK);
    router.ssdp.bind(0, LOOPBACK);
    await Promise.all([once(router.http, 'listening'), once(router.ssdp, 'listening')]);
    router.ssdp.on('message', (_message, sender) => {
      if (router.behaviour.answersSearch === false) return;
      const reply = [
        'HTTP/1.1 200 OK',
        'ST: urn:schemas-upnp-org:device:InternetGatewayDevice:1',
        `Location: http://${LOOPBACK}:${router.httpPort}/desc.xml`,
        '',
        '',
      ].join('\r\n');
      router.ssdp.send(reply, sender.port, sender.address);
    });
    return router;
  }

  get httpPort(): number {
    return (this.http.address() as AddressInfo).port;
  }

  get discovery(): DiscoveryOptions {
    return {
      routes: [{ localAddress: LOOPBACK }],
      ssdpEndpoints: [{ address: LOOPBACK, port: this.ssdp.address().port }],
      windowMs: 600,
    };
  }

  async stop(): Promise<void> {
    this.ssdp.close();
    this.http.closeAllConnections();
    this.http.close();
    await once(this.http, 'close');
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.url === '/desc.xml') {
      const services = this.behaviour.connected
        ? Object.keys(this.behaviour.connected).map(path => serviceXml(IP_SERVICE, path))
        : [serviceXml(this.behaviour.service ?? IP_SERVICE, '/ctl')];
      response.end(this.behaviour.description ?? deviceDescription(services.join('')));
      return;
    }
    if (this.behaviour.hangs) return;
    const body = await readBody(request);
    const [type = '', action = ''] = String(request.headers.soapaction)
      .replaceAll('"', '')
      .split('#');
    this.actions.push(`${request.url} ${action}`);
    const result = this.perform(action, body, request.url ?? '');
    if (typeof result === 'number') {
      response.statusCode = 500;
      response.end(
        envelope(
          `<s:Fault><faultcode>s:Client</faultcode><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0"><errorCode>${result}</errorCode></UPnPError></detail></s:Fault>`,
        ),
      );
      return;
    }
    const fields = Object.entries(result).map(([name, value]) => `<${name}>${value}</${name}>`);
    response.end(
      envelope(`<u:${action}Response xmlns:u="${type}">${fields.join('')}</u:${action}Response>`),
    );
  }

  private perform(
    action: string,
    body: string,
    path: string,
  ): Record<string, string | number> | number {
    const { behaviour } = this;
    const port = Number(field(body, 'NewExternalPort'));
    const mapping = this.mappings.get(port);
    switch (action) {
      case 'GetStatusInfo':
        return { NewConnectionStatus: behaviour.connected?.[path] ? 'Connected' : 'Disconnected' };
      case 'GetExternalIPAddress':
        return { NewExternalIPAddress: behaviour.externalAddress ?? '203.0.113.7' };
      case 'GetSpecificPortMappingEntry':
        if (behaviour.specificQueryFault) return behaviour.specificQueryFault;
        return mapping
          ? {
              NewInternalPort: mapping.internalPort,
              NewInternalClient: mapping.internalAddress,
              NewPortMappingDescription: mapping.description,
            }
          : 714;
      case 'AddPortMapping': {
        const lease = Number(field(body, 'NewLeaseDuration'));
        if (behaviour.addFault) return behaviour.addFault;
        if (behaviour.permanentLeasesOnly && lease > 0) return 725;
        if (!behaviour.ignoresAdd)
          this.mappings.set(port, {
            internalAddress: field(body, 'NewInternalClient'),
            internalPort: Number(field(body, 'NewInternalPort')),
            description: behaviour.dropsDescription ? '' : field(body, 'NewPortMappingDescription'),
            lease,
          });
        return {};
      }
      case 'DeletePortMapping':
        if (behaviour.removeFault) return behaviour.removeFault;
        if (behaviour.ignoresRemove) return {};
        return this.mappings.delete(port) ? {} : 714;
      default:
        return 401;
    }
  }
}
