import { isIPv4 } from 'node:net';
import {
  GatewayUnreachable,
  LEASE_SECONDS,
  MAPPING_DESCRIPTION,
  type AddOutcome,
  type Gateway,
  type PortMapping,
} from './gateway';
import { requestLan } from './lan-http';
import { childText, findAll, parseXml, type XmlNode } from './xml';

const SERVICE_TYPE = /^urn:schemas-upnp-org:service:(WANIPConnection|WANPPPConnection):[12]$/;
const FAULT = {
  invalidArgs: 402,
  noSuchEntry: 714,
  conflict: 718,
  onlyPermanentLeases: 725,
  conflictWithOtherMechanisms: 729,
};

class SoapFault extends Error {
  constructor(readonly fault: number) {
    super(`router fault ${fault}`);
    this.name = 'SoapFault';
  }
}

interface WanService {
  type: string;
  controlUrl: URL;
}

const escapeXml = (text: string): string =>
  text.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);

const parseReply = (body: string): XmlNode | null => {
  try {
    return parseXml(body);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
};

const callService = async (
  service: WanService,
  localAddress: string,
  action: string,
  args: [name: string, value: string | number][] = [],
): Promise<XmlNode> => {
  const fields = args.map(([name, value]) => `<${name}>${escapeXml(String(value))}</${name}>`);
  const { status, body } = await requestLan(service.controlUrl, {
    localAddress,
    headers: {
      'content-type': 'text/xml; charset="utf-8"',
      soapaction: `"${service.type}#${action}"`,
    },
    body:
      '<?xml version="1.0"?>' +
      '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"' +
      ' s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>' +
      `<u:${action} xmlns:u="${service.type}">${fields.join('')}</u:${action}>` +
      '</s:Body></s:Envelope>',
  });
  const reply = parseReply(body);
  const result = reply && findAll(reply, `${action}Response`)[0];
  if (status === 200 && result) return result;
  const fault = reply && findAll(reply, 'errorCode')[0];
  throw new SoapFault(Number(fault?.text) || status);
};

const isFault = (error: unknown, ...codes: number[]): error is SoapFault =>
  error instanceof SoapFault && codes.includes(error.fault);

const readServices = (description: XmlNode, location: URL): WanService[] => {
  const declaredBase = childText(description, 'URLBase');
  const base = URL.canParse(declaredBase) ? declaredBase : location.href;
  return findAll(description, 'service').flatMap(node => {
    const type = childText(node, 'serviceType');
    const path = childText(node, 'controlURL');
    if (!SERVICE_TYPE.test(type) || !URL.canParse(path, base)) return [];
    const controlUrl = new URL(path, base);
    return controlUrl.protocol === 'http:' && controlUrl.hostname === location.hostname
      ? [{ type, controlUrl }]
      : [];
  });
};

const isConnected = async (service: WanService, localAddress: string): Promise<boolean> => {
  try {
    const status = await callService(service, localAddress, 'GetStatusInfo');
    return childText(status, 'NewConnectionStatus') === 'Connected';
  } catch (error) {
    if (error instanceof SoapFault || error instanceof GatewayUnreachable) return false;
    throw error;
  }
};

const pickService = async (
  services: WanService[],
  localAddress: string,
): Promise<WanService | undefined> => {
  if (services.length < 2) return services[0];
  const connected = await Promise.all(services.map(service => isConnected(service, localAddress)));
  return services[Math.max(0, connected.indexOf(true))];
};

const createUpnpGateway = (service: WanService, localAddress: string): Gateway => {
  const call = (action: string, args?: [string, string | number][]): Promise<XmlNode> =>
    callService(service, localAddress, action, args);

  const mappingKey = (port: number): [string, string | number][] => [
    ['NewRemoteHost', ''],
    ['NewExternalPort', port],
    ['NewProtocol', 'TCP'],
  ];

  const add = (port: number, leaseSeconds: number): Promise<XmlNode> =>
    call('AddPortMapping', [
      ...mappingKey(port),
      ['NewInternalPort', port],
      ['NewInternalClient', localAddress],
      ['NewEnabled', 1],
      ['NewPortMappingDescription', MAPPING_DESCRIPTION],
      ['NewLeaseDuration', leaseSeconds],
    ]);

  const addWithSupportedLease = async (port: number): Promise<void> => {
    try {
      await add(port, LEASE_SECONDS);
    } catch (error) {
      if (!isFault(error, FAULT.onlyPermanentLeases, FAULT.invalidArgs)) throw error;
      await add(port, 0);
    }
  };

  return {
    localAddress,

    async readExternalAddress(): Promise<string | null> {
      try {
        const address = childText(await call('GetExternalIPAddress'), 'NewExternalIPAddress');
        return isIPv4(address) && address !== '0.0.0.0' ? address : null;
      } catch (error) {
        if (error instanceof SoapFault) return null;
        throw error;
      }
    },

    async findMapping(port): Promise<PortMapping | null | 'unreadable'> {
      try {
        const entry = await call('GetSpecificPortMappingEntry', mappingKey(port));
        return {
          internalAddress: childText(entry, 'NewInternalClient'),
          internalPort: Number(childText(entry, 'NewInternalPort')),
          description: childText(entry, 'NewPortMappingDescription'),
        };
      } catch (error) {
        if (isFault(error, FAULT.noSuchEntry)) return null;
        if (error instanceof SoapFault) return 'unreadable';
        throw error;
      }
    },

    async addMapping(port): Promise<AddOutcome> {
      try {
        await addWithSupportedLease(port);
        return 'open';
      } catch (error) {
        if (isFault(error, FAULT.conflict, FAULT.conflictWithOtherMechanisms)) return 'conflict';
        if (error instanceof SoapFault) return 'refused';
        throw error;
      }
    },

    async removeMapping(port): Promise<void> {
      try {
        await call('DeletePortMapping', mappingKey(port));
      } catch (error) {
        if (!isFault(error, FAULT.noSuchEntry)) throw error;
      }
    },
  };
};

export const openUpnpGateway = async (
  location: URL,
  localAddress: string,
): Promise<Gateway | null> => {
  const { status, body } = await requestLan(location, { localAddress });
  const description = status === 200 ? parseReply(body) : null;
  if (!description) return null;
  const service = await pickService(readServices(description, location), localAddress);
  return service ? createUpnpGateway(service, localAddress) : null;
};
