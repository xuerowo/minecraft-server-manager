import { isIPv4 } from 'node:net';
import { AppError } from '@shared/errors';
import type { PlayerDirectory, PlayerRecord } from '@shared/types';
import { readProperties, updateProperties } from '../propertiesFile';
import {
  identifiesByName,
  isPlayerName,
  isRememberedByServer,
  lookupPlayer,
  offlineUuid,
  readPlayerLists,
  sameName,
  samePlayer,
  setBanInFile,
  setIpBanInFile,
  setOpInFile,
  setWhitelistInFile,
  type ListTarget,
  type PlayerIdentity,
} from '../playerLists';
import type { ManagedServer } from './ManagedServer';
import { findPlayer, readPlayerRecords } from './playerRecords';
import type { ServerManager } from './ServerManager';

const CONFIRM_TIMEOUT_MS = 8_000;
const CONFIRM_INTERVAL_MS = 100;
const RELOADED = /^Reloaded the whitelist/;

interface PlayerChange {
  wanted: boolean;
  command: (name: string) => string;
  write: (target: ListTarget, player: PlayerIdentity) => Promise<void>;
  reloadable?: boolean;
  holds: (player: Pick<PlayerRecord, 'op' | 'whitelisted' | 'ban'>) => boolean;
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 200);

const notApplied = (name: string): AppError => new AppError('player-change-unconfirmed', { name });

const listTarget = ({ directory, facts }: ManagedServer): ListTarget => ({
  directory,
  version: facts.version,
});

const whitelistChange = (listed: boolean): PlayerChange => ({
  wanted: listed,
  command: name => `whitelist ${listed ? 'add' : 'remove'} ${name}`,
  write: (target, player) => setWhitelistInFile(target, player, listed),
  reloadable: true,
  holds: player => player.whitelisted,
});

export class PlayerService {
  constructor(
    private readonly manager: ServerManager,
    private readonly confirmTimeoutMs = CONFIRM_TIMEOUT_MS,
  ) {}

  async directory(id: string): Promise<PlayerDirectory> {
    const server = this.manager.get(id);
    return { ...(await readPlayerRecords(server)), whitelistEnabled: server.facts.whitelist };
  }

  private exclusive<T>(id: string, task: (server: ManagedServer) => Promise<T>): Promise<T> {
    return this.manager.edit(id, server => {
      if (server.state === 'starting' || server.state === 'stopping')
        throw new AppError('server-busy');
      return task(server);
    });
  }

  private async confirm(
    server: ManagedServer,
    failure: AppError,
    reflected: () => Promise<boolean>,
  ): Promise<void> {
    const deadline = Date.now() + this.confirmTimeoutMs;
    for (;;) {
      const final = Date.now() >= deadline || server.state !== 'running';
      const done = await reflected().catch((error: unknown) => {
        if (final) throw error;
        return false;
      });
      if (done) return;
      if (final) throw failure;
      await new Promise(resolve => setTimeout(resolve, CONFIRM_INTERVAL_MS));
    }
  }

  private async resolve(
    server: ManagedServer,
    name: string,
    adding: boolean,
  ): Promise<PlayerIdentity> {
    const { onlineMode, version } = server.facts;
    const { players } = await readPlayerRecords(server);
    const { player, certain } = findPlayer(players, name, onlineMode) ?? {};
    if (player && (certain || !adding || identifiesByName(version))) return player;
    const cached = !onlineMode && player?.uuid && player.name === name;
    if (cached) return player;
    if (!isPlayerName(name)) throw new AppError('player-not-found', { name });
    if (identifiesByName(version)) return { uuid: '', name };
    return onlineMode ? lookupPlayer(name) : { uuid: offlineUuid(name), name };
  }

  private async apply(server: ManagedServer, name: string, change: PlayerChange): Promise<void> {
    const { uuid, name: exactName } = await this.resolve(server, name, change.wanted);
    const player = { uuid, name: exactName };
    const target = listTarget(server);
    if (server.state !== 'running') return change.write(target, player);
    const byName = identifiesByName(target.version);
    if (!server.facts.onlineMode && !byName) {
      if (change.reloadable) {
        await change.write(target, player);
        const answer = await server.query('whitelist reload', [RELOADED], this.confirmTimeoutMs);
        if (answer.length === 0) throw notApplied(player.name);
        return;
      }
      const recognized =
        server.players.has(player.name) || (await isRememberedByServer(target.directory, player));
      if (change.wanted && !recognized)
        throw new AppError('player-not-joined', { name: player.name });
    }

    const holders = async (): Promise<PlayerIdentity[]> =>
      (await readPlayerLists(target.directory, target.version)).players.filter(
        entry => sameName(entry.name, player.name) && change.holds(entry),
      );
    const before = (await holders()).length;
    server.runCommand(change.command(byName ? player.name.toLowerCase() : player.name));
    await this.confirm(server, notApplied(player.name), async () => {
      const now = await holders();
      return change.wanted
        ? now.length > before || now.some(entry => samePlayer(entry, player))
        : now.length < before || now.length === 0;
    });
  }

  private change(id: string, name: string, change: PlayerChange): Promise<void> {
    return this.exclusive(id, server => this.apply(server, name, change));
  }

  setOp(id: string, name: string, op: boolean): Promise<void> {
    return this.change(id, name, {
      wanted: op,
      command: player => `${op ? 'op' : 'deop'} ${player}`,
      write: (target, player) => setOpInFile(target, player, op ? 4 : null),
      holds: player => player.op !== undefined,
    });
  }

  setWhitelisted(id: string, name: string, listed: boolean): Promise<void> {
    return this.change(id, name, whitelistChange(listed));
  }

  setBanned(id: string, name: string, reason: string | null): Promise<void> {
    const text = reason === null ? null : oneLine(reason);
    return this.change(id, name, {
      wanted: text !== null,
      command: player => (text === null ? `pardon ${player}` : `ban ${player} ${text}`.trim()),
      write: (target, player) => setBanInFile(target, player, text),
      holds: player => player.ban !== undefined,
    });
  }

  banIp(id: string, address: string, reason: string): Promise<void> {
    const ip = address.trim();
    if (!isIPv4(ip)) return Promise.reject(new AppError('ip-invalid', { ip }));
    return this.changeIp(id, ip, oneLine(reason));
  }

  pardonIp(id: string, ip: string): Promise<void> {
    return this.changeIp(id, ip, null);
  }

  private changeIp(id: string, ip: string, reason: string | null): Promise<void> {
    return this.exclusive(id, async server => {
      const target = listTarget(server);
      if (server.state !== 'running') return setIpBanInFile(target, ip, reason);
      server.runCommand(
        reason === null ? `pardon-ip ${oneLine(ip)}` : `ban-ip ${ip} ${reason}`.trim(),
      );
      await this.confirm(server, notApplied(ip), async () => {
        const { ipBans } = await readPlayerLists(target.directory, target.version);
        return ipBans.some(ban => ban.ip === ip) === (reason !== null);
      });
    });
  }

  kick(id: string, name: string, reason: string): Promise<void> {
    return this.exclusive(id, async server => {
      if (!server.players.has(name)) throw new AppError('player-not-found', { name });
      server.runCommand(`kick ${name} ${oneLine(reason)}`.trim());
      await this.confirm(server, notApplied(name), () =>
        Promise.resolve(!server.players.has(name)),
      );
    });
  }

  setWhitelistEnabled(id: string, enabled: boolean): Promise<void> {
    return this.exclusive(id, server => this.enableWhitelist(server, enabled));
  }

  private async enableWhitelist(server: ManagedServer, enabled: boolean): Promise<void> {
    const change = { 'white-list': String(enabled) };
    if (server.state !== 'running') {
      await updateProperties(server.directory, change);
      return server.refreshFacts();
    }
    server.runCommand(`whitelist ${enabled ? 'on' : 'off'}`);
    await this.confirm(server, new AppError('whitelist-not-switched'), async () => {
      const saved = (await readProperties(server.directory)).get('white-list');
      return (saved === 'true') === enabled;
    });
    const { pendingProperties } = server.meta.data;
    if ('white-list' in pendingProperties)
      await server.meta.update({ pendingProperties: { ...pendingProperties, ...change } });
    server.facts = { ...server.facts, whitelist: enabled };
    this.manager.publish(server);
  }

  whitelistEveryone(id: string): Promise<number> {
    return this.exclusive(id, async server => {
      const { players } = await readPlayerRecords(server);
      const played = players.filter(player => player.online || player.lastSeen !== undefined);
      const names = new Set(played.map(player => player.name));
      const failed: string[] = [];
      let count = 0;
      for (const name of names) {
        const player = findPlayer(played, name, server.facts.onlineMode)?.player;
        if (!player || player.whitelisted || player.ban) continue;
        try {
          await this.apply(server, name, whitelistChange(true));
          count++;
        } catch (error) {
          if (!(error instanceof AppError) || error.code === 'list-corrupt') throw error;
          failed.push(name);
        }
      }
      if (failed.length > 0)
        throw new AppError('whitelist-incomplete', { names: failed.join(', '), count });
      await this.enableWhitelist(server, true);
      return count;
    });
  }
}
