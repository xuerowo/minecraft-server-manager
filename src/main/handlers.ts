import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { z } from 'zod';
import { listVersions } from '@lib/catalog';
import { exists } from '@lib/files';
import { locatePlayers } from '@lib/manager/livePlayers';
import { kindsReachableFrom } from '@lib/manager/Provisioner';
import { PLAYIT_DOWNLOAD_URL, PLAYIT_TUNNELS_URL } from '@lib/network';
import { AppError } from '@shared/errors';
import {
  LINK_TARGETS,
  type CommandInput,
  type CommandName,
  type CommandOutput,
  type LinkTarget,
} from '@shared/ipc';
import type { AppSettings, AppStatus } from '@shared/types';
import type { Translate } from '@shared/i18n';
import type { Services } from './services';
import { settingsSchema } from './settings';

export interface AppControls {
  window: () => BrowserWindow;
  translate: () => Translate;
  status: () => AppStatus;
  applySettings: (change: Partial<AppSettings>) => Promise<void>;
  hide: () => void;
  quit: () => void;
  checkUpdate: () => Promise<void>;
  installUpdate: () => void;
  logFolder: string;
}

interface Handler<Name extends CommandName> {
  input: z.ZodType<CommandInput<Name>>;
  run: (input: CommandInput<Name>) => CommandOutput<Name> | Promise<CommandOutput<Name>>;
}

export type Handlers = { [Name in CommandName]: Handler<Name> };

const LINKS: Record<Exclude<LinkTarget, 'log-folder' | 'firewall'>, string> = {
  'playit-download': PLAYIT_DOWNLOAD_URL,
  'playit-tunnels': PLAYIT_TUNNELS_URL,
  eula: 'https://aka.ms/MinecraftEULA',
  releases: 'https://github.com/xuerowo/minecraft-server-manager/releases',
};

const text = z.string().max(4_096);
const nothing = z.null();
const byId = z.object({ id: text });
const kind = z.enum(['vanilla', 'paper', 'fabric']);
const port = z.number().int().min(1).max(65_535);
const memory = z.number().int().min(512).max(4_194_304);
const newServer = {
  name: text,
  kind,
  version: text.regex(/^[\w.-]+$/),
  port,
  maxMemoryMb: memory,
  acceptEula: z.boolean(),
};
const cover = z.object({ x: z.number(), z: z.number(), scale: z.number().positive().max(64) });

const done = async (work: Promise<unknown> | void): Promise<null> => {
  await work;
  return null;
};

export const createHandlers = (services: Services, controls: AppControls): Handlers => {
  const {
    manager,
    provisioner,
    players,
    worlds,
    backups,
    network,
    mods,
    properties,
    covers,
    maps,
  } = services;

  const pick = async (options: OpenDialogOptions): Promise<string | null> => {
    const { canceled, filePaths } = await dialog.showOpenDialog(controls.window(), options);
    return canceled ? null : (filePaths[0] ?? null);
  };

  const open = async (target: LinkTarget): Promise<void> => {
    if (target === 'log-folder') await shell.openPath(controls.logFolder);
    else if (target === 'firewall')
      spawn('control.exe', ['/name', 'Microsoft.WindowsFirewall', '/page', 'pageConfigureApps'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    else await shell.openExternal(LINKS[target]);
  };

  return {
    'app.status': { input: nothing, run: () => controls.status() },
    'app.settings': {
      input: settingsSchema.partial(),
      run: async change => {
        await controls.applySettings(change);
        return controls.status();
      },
    },
    'app.pick-folder': {
      input: z.object({ current: text }),
      run: ({ current }) =>
        pick({ defaultPath: current, properties: ['openDirectory', 'createDirectory'] }),
    },
    'app.pick-world': {
      input: z.object({ kind: z.enum(['archive', 'folder']) }),
      run: input =>
        input.kind === 'folder'
          ? pick({ properties: ['openDirectory'] })
          : pick({ properties: ['openFile'], filters: [{ name: 'ZIP', extensions: ['zip'] }] }),
    },
    'app.pick-java': {
      input: nothing,
      run: () =>
        pick({ properties: ['openFile'], filters: [{ name: 'java.exe', extensions: ['exe'] }] }),
    },
    'app.open': {
      input: z.object({ target: z.enum(LINK_TARGETS) }),
      run: ({ target }) => done(open(target)),
    },
    'app.open-project': {
      input: z.object({
        slug: text.regex(/^[\w!@$()`.+,"\-']{1,64}$/),
        kind: z.enum(['mod', 'plugin']),
      }),
      run: ({ slug, kind: type }) =>
        done(shell.openExternal(`https://modrinth.com/${type}/${encodeURIComponent(slug)}`)),
    },
    'app.hide': {
      input: z.object({ remember: z.boolean() }),
      run: async ({ remember }) => {
        if (remember) await controls.applySettings({ closeHintShown: true });
        controls.hide();
        return null;
      },
    },
    'app.quit': { input: nothing, run: () => done(controls.quit()) },
    'app.check-update': { input: nothing, run: () => done(controls.checkUpdate()) },
    'app.install-update': { input: nothing, run: () => done(controls.installUpdate()) },

    'servers.list': { input: nothing, run: () => manager.settled() },
    'servers.rescan': { input: nothing, run: () => done(manager.scan()) },
    'servers.versions': { input: z.object({ kind }), run: input => listVersions(input.kind) },
    'servers.suggest-port': { input: nothing, run: () => manager.suggestPort() },
    'servers.create': { input: z.object(newServer), run: input => provisioner.create(input) },
    'servers.inspect-world': {
      input: z.object({ path: text }),
      run: ({ path }) => provisioner.inspect(path),
    },
    'servers.import': {
      input: z.object({ ...newServer, token: text, worldIndex: z.number().int().min(0) }),
      run: input => provisioner.import(input),
    },
    'servers.remove': {
      input: byId,
      run: async ({ id }) => {
        const server = manager.get(id);
        await manager.remove(id);
        return done(covers.forget(server));
      },
    },

    'server.start': { input: byId, run: ({ id }) => done(manager.start(id)) },
    'server.stop': { input: byId, run: ({ id }) => done(manager.stop(id)) },
    'server.restart': { input: byId, run: ({ id }) => done(manager.restart(id)) },
    'server.kill': { input: byId, run: ({ id }) => done(manager.kill(id)) },
    'server.accept-eula': { input: byId, run: ({ id }) => done(manager.acceptEula(id)) },
    'server.dismiss-exit': { input: byId, run: ({ id }) => done(manager.dismissExit(id)) },
    'server.rename': {
      input: byId.extend({ name: text }),
      run: ({ id, name }) => done(manager.rename(id, name)),
    },
    'server.command': {
      input: byId.extend({ command: z.string().max(32_000) }),
      run: ({ id, command }) => done(manager.get(id).runCommand(command)),
    },
    'server.console': { input: byId, run: ({ id }) => manager.get(id).history() },
    'server.events': { input: byId, run: ({ id }) => [...manager.get(id).meta.data.events] },
    'server.metrics': { input: byId, run: ({ id }) => manager.get(id).metrics() },
    'server.watch': {
      input: z.object({ id: text.nullable() }),
      run: ({ id }) => {
        for (const server of manager.all()) server.watched = server.id === id;
        return null;
      },
    },
    'server.reveal': {
      input: byId.extend({ file: z.enum(['folder', 'log']).optional() }),
      run: async ({ id, file }) => {
        const { directory } = manager.get(id);
        const log = join(directory, 'logs', 'latest.log');
        if (file === 'log' && (await exists(log))) shell.showItemInFolder(log);
        else await shell.openPath(directory);
        return null;
      },
    },
    'server.options': { input: byId, run: ({ id }) => manager.get(id).meta.options },
    'server.set-options': {
      input: byId.extend({
        change: z
          .object({
            autoRestart: z.boolean(),
            startWithApp: z.boolean(),
            idleStopMinutes: z.number().int().min(1).max(10_080).nullable(),
            autoBackup: z.boolean(),
            openPort: z.boolean().nullable(),
            allowReachabilityCheck: z.boolean(),
          })
          .partial(),
      }),
      run: ({ id, change }) => manager.setOptions(id, change),
    },
    'server.launch': { input: byId, run: ({ id }) => manager.launchSettings(id) },
    'server.set-launch': {
      input: byId.extend({
        settings: z.object({
          minMemoryMb: z.number().int(),
          maxMemoryMb: z.number().int(),
          javaArgs: text,
          javaPath: text.optional(),
        }),
      }),
      run: ({ id, settings }) => done(manager.setLaunchSettings(id, settings)),
    },
    'server.properties': { input: byId, run: ({ id }) => properties.read(id) },
    'server.set-properties': {
      input: byId.extend({ changes: z.record(z.string(), text) }),
      run: ({ id, changes }) => done(properties.write(id, changes)),
    },
    'server.upgrade-kinds': {
      input: byId,
      run: ({ id }) => kindsReachableFrom(manager.get(id).facts.kind),
    },
    'server.upgrade': {
      input: byId.extend({ kind, version: newServer.version }),
      run: async input => {
        const server = manager.get(input.id);
        await provisioner.upgrade(input.id, input.kind, input.version);
        void covers.render(server);
        return null;
      },
    },

    'players.list': { input: byId, run: ({ id }) => players.directory(id) },
    'players.op': {
      input: byId.extend({ name: text, op: z.boolean() }),
      run: ({ id, name, op }) => done(players.setOp(id, name, op)),
    },
    'players.whitelist': {
      input: byId.extend({ name: text, listed: z.boolean() }),
      run: ({ id, name, listed }) => done(players.setWhitelisted(id, name, listed)),
    },
    'players.ban': {
      input: byId.extend({ name: text, reason: text.nullable() }),
      run: ({ id, name, reason }) => done(players.setBanned(id, name, reason)),
    },
    'players.ban-ip': {
      input: byId.extend({ ip: text, reason: text }),
      run: ({ id, ip, reason }) => done(players.banIp(id, ip, reason)),
    },
    'players.pardon-ip': {
      input: byId.extend({ ip: text }),
      run: ({ id, ip }) => done(players.pardonIp(id, ip)),
    },
    'players.kick': {
      input: byId.extend({ name: text, reason: text }),
      run: ({ id, name, reason }) => done(players.kick(id, name, reason)),
    },
    'players.whitelist-enabled': {
      input: byId.extend({ enabled: z.boolean() }),
      run: ({ id, enabled }) => done(players.setWhitelistEnabled(id, enabled)),
    },
    'players.whitelist-everyone': { input: byId, run: ({ id }) => players.whitelistEveryone(id) },

    'worlds.list': { input: byId, run: ({ id }) => worlds.list(id) },
    'worlds.activate': {
      input: byId.extend({ name: text }),
      run: async ({ id, name }) => {
        await worlds.activate(id, name);
        return done(covers.render(manager.get(id)));
      },
    },
    'worlds.fresh': {
      input: byId.extend({ name: text, seed: text }),
      run: async ({ id, name, seed }) => {
        await worlds.startFresh(id, name, seed);
        return done(covers.render(manager.get(id)));
      },
    },
    'worlds.replace': {
      input: byId.extend({ token: text, worldIndex: z.number().int().min(0) }),
      run: async ({ id, token, worldIndex }) => {
        const server = manager.get(id);
        await worlds.replace(id, token, worldIndex);
        await maps.forget(server.worldDirectory);
        void covers.render(server);
        return null;
      },
    },
    'worlds.remove': {
      input: byId.extend({ name: text }),
      run: async ({ id, name }) => {
        await worlds.remove(id, name);
        return done(maps.forget(join(manager.get(id).directory, name)));
      },
    },

    'backups.list': { input: byId, run: ({ id }) => backups.list(id) },
    'backups.create': {
      input: byId.extend({ note: text }),
      run: ({ id, note }) => done(backups.create(id, 'manual', note)),
    },
    'backups.restore': {
      input: byId.extend({
        backupId: text,
        selection: z.object({
          world: text.nullable(),
          program: z.boolean(),
          settings: z.boolean(),
          playerLists: z.boolean(),
          mods: z.boolean(),
        }),
      }),
      run: async ({ id, backupId, selection }) => {
        const server = manager.get(id);
        await backups.restore(id, backupId, selection);
        if (selection.world !== null) {
          await maps.forget(server.worldDirectory);
          void covers.render(server);
        }
        return null;
      },
    },
    'backups.remove': {
      input: z.object({ backupId: text }),
      run: ({ backupId }) => done(backups.remove(backupId)),
    },
    'backups.usage': { input: nothing, run: () => backups.usage() },
    'backups.reveal': {
      input: z.object({ backupId: text }),
      run: async ({ backupId }) => {
        shell.showItemInFolder((await backups.locate(backupId)).id);
        return null;
      },
    },

    'map.view': {
      input: byId,
      run: async ({ id }) => {
        const server = manager.get(id);
        if (!server.facts.hasWorld) throw new AppError('map-no-terrain');
        const view = await maps.view(server.worldDirectory);
        return { ...view, coverCenter: covers.framing(server) ?? view.coverCenter };
      },
    },
    'map.players': { input: byId, run: ({ id }) => locatePlayers(manager.get(id)) },
    'map.set-cover': {
      input: byId.extend({ view: cover.nullable() }),
      run: async ({ id, view }) => {
        const server = manager.get(id);
        const { veiled } = server.meta.data.cover;
        await server.meta.update({ cover: { veiled, ...(view ? { view } : {}) } });
        return done(covers.render(server));
      },
    },
    'map.unveil': {
      input: byId,
      run: async ({ id }) => {
        const server = manager.get(id);
        await server.meta.update({ cover: { ...server.meta.data.cover, veiled: false } });
        manager.publish(server);
        return null;
      },
    },

    'network.status': { input: byId, run: ({ id }) => network.status(id) },
    'network.check': { input: byId, run: ({ id }) => network.check(id) },
    'network.set-port': {
      input: byId.extend({ open: z.boolean() }),
      run: input => network.setPort(input.id, input.open),
    },
    'network.set-tunnel': {
      input: byId.extend({ address: text }),
      run: ({ id, address }) => network.setTunnel(id, address),
    },

    'mods.list': {
      input: byId.extend({ lookUp: z.boolean() }),
      run: ({ id, lookUp }) => mods.list(id, lookUp),
    },
    'mods.search': {
      input: byId.extend({ query: text, offset: z.number().int().min(0) }),
      run: ({ id, query, offset }) => mods.search(id, query, offset),
    },
    'mods.plan': {
      input: byId.extend({ projectIds: z.array(text).min(1) }),
      run: ({ id, projectIds }) => mods.plan(id, projectIds),
    },
    'mods.install': {
      input: byId.extend({ projectIds: z.array(text).min(1) }),
      run: ({ id, projectIds }) => done(mods.install(id, projectIds)),
    },
    'mods.updates': { input: byId, run: ({ id }) => mods.updates(id) },
    'mods.update': {
      input: byId.extend({ files: z.array(text).min(1) }),
      run: ({ id, files }) => done(mods.update(id, files)),
    },
    'mods.enable': {
      input: byId.extend({ file: text, enabled: z.boolean(), force: z.boolean() }),
      run: ({ id, file, enabled, force }) => done(mods.setEnabled(id, file, enabled, force)),
    },
    'mods.remove': {
      input: byId.extend({ files: z.array(text).min(1), force: z.boolean() }),
      run: ({ id, files, force }) => done(mods.remove(id, files, force)),
    },
    'mods.export': {
      input: byId.extend({ format: z.enum(['text', 'mrpack']) }),
      run: async ({ id, format }) => {
        const extension = format === 'text' ? 'txt' : 'mrpack';
        const server = manager.get(id);
        const { canceled, filePath } = await dialog.showSaveDialog(controls.window(), {
          defaultPath: join(dirname(manager.directory), `${server.id}.${extension}`),
          filters: [{ name: extension, extensions: [extension] }],
        });
        if (canceled || !filePath) return { saved: false, unresolved: [] };
        return { saved: true, unresolved: await mods.export(id, format, filePath) };
      },
    },

    'tasks.list': { input: nothing, run: () => manager.tasks.list() },
    'tasks.cancel': { input: byId, run: ({ id }) => done(manager.tasks.cancel(id)) },
  };
};
