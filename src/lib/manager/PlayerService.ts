import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '@shared/errors';
import type { PlayerDirectory } from '@shared/types';
import { updateProperties } from '../propertiesFile';
import {
  isPlayerName,
  lookupPlayer,
  readPlayerLists,
  setBanInFile,
  setIpBanInFile,
  setOpInFile,
  setWhitelistInFile,
  type PlayerIdentity,
} from '../playerLists';
import type { ManagedServer } from './ManagedServer';
import type { ServerManager } from './ServerManager';

const DATA_FOLDERS = [join('players', 'data'), 'playerdata'];
const LIST_WRITE_DELAY_MS = 400;

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 200);

export class PlayerService {
  constructor(private readonly manager: ServerManager) {}

  async directory(id: string): Promise<PlayerDirectory> {
    const server = this.manager.get(id);
    const { players, ipBans } = await readPlayerLists(server.directory);
    const records = await Promise.all(
      players.map(async player => {
        const lastSeen = await this.lastSeen(server, player.uuid);
        return {
          ...player,
          online: server.players.has(player.name),
          ...(lastSeen ? { lastSeen } : {}),
        };
      }),
    );
    return { players: records, ipBans, whitelistEnabled: server.facts.whitelist };
  }

  private async lastSeen(server: ManagedServer, uuid: string): Promise<number | undefined> {
    for (const folder of DATA_FOLDERS) {
      const info = await stat(join(server.worldDirectory, folder, `${uuid}.dat`)).catch(() => null);
      if (info) return info.mtimeMs;
    }
    return undefined;
  }

  private async resolve(server: ManagedServer, name: string): Promise<PlayerIdentity> {
    const known = (await readPlayerLists(server.directory)).players.find(
      player => player.name.toLowerCase() === name.toLowerCase(),
    );
    if (known) return { uuid: known.uuid, name: known.name };
    if (!isPlayerName(name)) throw new AppError('player-not-found', { name });
    return lookupPlayer(name);
  }

  private async apply(
    id: string,
    name: string,
    command: (player: string) => string,
    write: (directory: string, player: PlayerIdentity) => Promise<void>,
  ): Promise<void> {
    const server = this.manager.get(id);
    if (server.state === 'starting' || server.state === 'stopping')
      throw new AppError('server-busy');
    const player = await this.resolve(server, name);
    if (server.state !== 'running') return write(server.directory, player);
    server.runCommand(command(player.name));
    await new Promise(resolve => setTimeout(resolve, LIST_WRITE_DELAY_MS));
  }

  setOp(id: string, name: string, op: boolean): Promise<void> {
    return this.apply(
      id,
      name,
      player => `${op ? 'op' : 'deop'} ${player}`,
      (directory, player) => setOpInFile(directory, player, op ? 4 : null),
    );
  }

  setWhitelisted(id: string, name: string, listed: boolean): Promise<void> {
    return this.apply(
      id,
      name,
      player => `whitelist ${listed ? 'add' : 'remove'} ${player}`,
      (directory, player) => setWhitelistInFile(directory, player, listed),
    );
  }

  setBanned(id: string, name: string, reason: string | null): Promise<void> {
    return this.apply(
      id,
      name,
      player => (reason === null ? `pardon ${player}` : `ban ${player} ${oneLine(reason)}`.trim()),
      (directory, player) =>
        setBanInFile(directory, player, reason === null ? null : oneLine(reason)),
    );
  }

  async pardonIp(id: string, ip: string): Promise<void> {
    const server = this.manager.get(id);
    if (server.state === 'running') server.runCommand(`pardon-ip ${oneLine(ip)}`);
    else await setIpBanInFile(server.directory, ip, null);
  }

  kick(id: string, name: string, reason: string): void {
    const server = this.manager.get(id);
    if (!server.players.has(name)) throw new AppError('player-not-found', { name });
    server.runCommand(`kick ${name} ${oneLine(reason)}`.trim());
  }

  async setWhitelistEnabled(id: string, enabled: boolean): Promise<void> {
    const server = this.manager.get(id);
    if (server.state === 'running') server.runCommand(`whitelist ${enabled ? 'on' : 'off'}`);
    await updateProperties(server.directory, { 'white-list': String(enabled) });
    await server.refreshFacts();
  }

  async whitelistEveryone(id: string): Promise<number> {
    const { players } = await this.directory(id);
    const missing = players.filter(player => !player.whitelisted && !player.ban);
    for (const player of missing) await this.setWhitelisted(id, player.name, true);
    await this.setWhitelistEnabled(id, true);
    return missing.length;
  }
}
