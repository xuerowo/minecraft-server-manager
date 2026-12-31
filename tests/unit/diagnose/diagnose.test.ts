import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diagnose, type DiagnosisInput } from '@lib/diagnose';
import { createTranslator } from '@shared/i18n';
import type { Diagnosis, DiagnosisCause } from '@shared/types';

const read = (name: string): string[] =>
  readFileSync(join(import.meta.dirname, 'fixtures', `${name}.txt`), 'utf8')
    .trimEnd()
    .split('\n');

const explain = (lines: string[], extra: Partial<DiagnosisInput> = {}): Diagnosis =>
  diagnose({ lines, exitCode: 1, stage: 'starting', port: 25565, memoryMb: 4096, ...extra });

const RECORDED: [string, DiagnosisCause, Diagnosis['params']][] = [
  ['bat-nojava437', 'java-missing', {}],
  ['bat-nojava950', 'java-missing', {}],
  ['bat-nopath437', 'java-missing', {}],
  ['bat-nopath950', 'java-missing', {}],
  ['arg-badmem-j21', 'java-args-invalid', { argument: '-Xmx4Q' }],
  ['arg-cms-j21', 'java-args-invalid', { argument: 'UseConcMarkSweepGC' }],
  ['arg-conflict-j21', 'java-args-invalid', { argument: '-XX:+Use…GC' }],
  ['arg-exp-j21', 'java-args-invalid', { argument: 'G1NewSizePercent' }],
  ['arg-minmax-j21', 'java-args-invalid', { argument: '-Xms' }],
  ['arg-small-j21', 'java-args-invalid', { argument: '-Xmx' }],
  ['arg-unrec-j21', 'java-args-invalid', { argument: '-Xfoo' }],
  ['arg-word-j21', 'java-args-invalid', { argument: 'foo' }],
  ['arg-bignum-j21', 'not-enough-system-memory', { memory: '4 GB' }],
  ['arg-huge-j21', 'not-enough-system-memory', { memory: '4 GB' }],
  ['arg-native-j21', 'not-enough-system-memory', { memory: '4 GB' }],
  ['eula-1.7.10', 'eula-not-accepted', {}],
  ['eula-26.4.1', 'eula-not-accepted', {}],
  ['port-1.8.9', 'port-in-use', { port: 25890 }],
  ['port-26.4.1', 'port-in-use', { port: 25890 }],
  ['port-paper-1.21.8', 'port-in-use', { port: 25890 }],
  ['locked-26.4.1', 'world-locked', {}],
  ['old-1.21.8-j17', 'java-too-old', { required: 21, current: 17 }],
  ['old-paper-1.21.8-j8', 'java-too-old', { required: 17 }],
  ['f1201-j16', 'java-too-old', { required: 17, current: 16 }],
  ['n218-j17', 'java-too-old', { required: 21 }],
  ['fab-needjava', 'java-too-old', { required: 25 }],
  ['new-paper-1.16.5', 'java-too-new', { required: 16, current: 26 }],
  ['f1122-j17', 'java-too-new', { required: 8 }],
  ['f1165-j17', 'java-too-new', { required: 8 }],
  ['oom160-26.4.1', 'out-of-memory', { memory: '4 GB' }],
  ['plug-oom', 'out-of-memory', { memory: '4 GB' }],
  ['jar-trunc-j21', 'jar-corrupt', { file: 'server.jar' }],
  ['jar-missing-j21', 'jar-corrupt', { file: 'server.jar' }],
  ['jar-nomain-j21', 'jar-corrupt', { file: 'server.jar' }],
  ['jar-client', 'jar-corrupt', { file: 'server.jar' }],
  ['jar-mid-26', 'jar-corrupt', { file: 'server.jar' }],
  ['fab-corrupt', 'jar-corrupt', { file: 'mods/broken.jar' }],
  ['n218-corrupt', 'jar-corrupt', { file: 'mods/broken.jar' }],
  ['f1201-corrupt', 'jar-corrupt', { file: 'mods/*.jar' }],
  [
    'fab-missing2',
    'mod-dependency-missing',
    { mod: 'Way Stones', dependency: 'fabric-api, cloth-config' },
  ],
  [
    'fab-cn-missing2',
    'mod-dependency-missing',
    { mod: 'Way Stones', dependency: 'fabric-api, cloth-config' },
  ],
  [
    'fab-en-missing2',
    'mod-dependency-missing',
    { mod: 'Way Stones', dependency: 'fabric-api, cloth-config' },
  ],
  ['f1201-missing', 'mod-dependency-missing', { mod: 'waystones', dependency: 'balm' }],
  ['n218-missing', 'mod-dependency-missing', { mod: 'waystones', dependency: 'balm' }],
  ['f1165-missing', 'mod-dependency-missing', { mod: 'waystones', dependency: 'balm' }],
  ['f1122-missing', 'mod-dependency-missing', { mod: 'Way Stones', dependency: 'balm' }],
  ['plug-dep', 'mod-dependency-missing', { mod: 'NeedsVault', dependency: 'Vault, ProtocolLib' }],
  ['fab-wrongdep', 'mod-incompatible', { mod: 'Way Stones', dependency: 'Lib X' }],
  ['fab-breaks', 'mod-incompatible', { mod: 'Sod', dependency: 'Opti' }],
  ['fab-en-breaks', 'mod-incompatible', { mod: 'Sod', dependency: 'Opti' }],
  ['fab-en-wrongmc', 'mod-incompatible', { mod: 'Old Mod', dependency: 'Minecraft' }],
  ['fab-needloader', 'mod-incompatible', { mod: 'New Loader', dependency: 'Fabric Loader' }],
  ['f1201-wrongdep', 'mod-incompatible', { mod: 'waystones', dependency: 'libx' }],
  ['f1122-wrongmc', 'mod-incompatible', { mod: 'oldmod', dependency: 'Minecraft' }],
  ['f1122-dup', 'mod-duplicate', { mod: 'dup' }],
  ['fab-boom', 'mod-crash', { mod: 'boommod' }],
  ['fab-mixin', 'mod-crash', { mod: 'mixmod' }],
  ['f1201-boom', 'mod-crash', { mod: 'boommod' }],
  ['f1122-boom', 'mod-crash', { mod: 'boommod' }],
  ['plug-api', 'plugin-failed', { plugin: 'Future-1.jar' }],
  ['newer-26.4.1-on-1.21.8', 'world-newer', {}],
  ['newer-26.4.1-on-1.17.1', 'world-newer', {}],
  ['corrupt-both-26.4.1', 'world-corrupt', {}],
  ['corrupt-both-paper-1.21.8', 'world-corrupt', {}],
  ['ip-1.8.9', 'config-invalid', { where: 'server.properties: server-ip' }],
  ['ip-26.4.1', 'config-invalid', { where: 'server.properties: server-ip' }],
  ['ip2-paper-1.21.8', 'config-invalid', { where: 'server.properties: server-ip' }],
  ['portbig-1.21.8', 'config-invalid', { where: 'server.properties: server-port' }],
  ['unicode-1.21.8', 'config-invalid', { where: 'server.properties' }],
  ['gen-1.21.8', 'config-invalid', { where: 'server.properties: generator-settings' }],
  ['gen-paper-1.21.8', 'config-invalid', { where: 'server.properties: generator-settings' }],
  ['tls-26', 'config-invalid', { where: 'server.properties: management-server-tls-keystore' }],
  ['datapack-1.17.1', 'config-invalid', { where: 'datapacks' }],
  ['datapack-26.4.1', 'config-invalid', { where: 'datapacks/broken' }],
  ['yml-spigot', 'config-invalid', { where: 'spigot.yml' }],
  ['yml-paper', 'config-invalid', { where: 'config/paper-global.yml' }],
];

describe('recorded failures while starting', () => {
  it.each(RECORDED)('%s is %s', (name, cause, params) => {
    const diagnosis = explain(read(name));
    expect(diagnosis).toMatchObject({ cause, params });
    expect(diagnosis.excerpt.length).toBeGreaterThan(0);
    expect(diagnosis.excerpt.length).toBeLessThanOrEqual(6);
  });
});

describe('recorded failures while running', () => {
  it.each([
    ['watchdog-1.21.8', 'watchdog'],
    ['freeze2', 'watchdog'],
    ['plug-oom', 'out-of-memory'],
    ['plug-corrupt', 'unknown'],
    ['ok-1.8.9', 'unknown'],
    ['bot-v12111', 'unknown'],
  ] as const)('%s is %s', (name, cause) => {
    expect(explain(read(name), { stage: 'running' }).cause).toBe(cause);
  });
});

const log = (...bodies: string[]) =>
  bodies.map(body => `[12:00:00] [Server thread/ERROR]: ${body}`);

describe('messages quoted from other systems', () => {
  it.each([
    [log('Failed to save', 'java.io.IOException: No space left on device'), 'disk-full'],
    [log('java.io.IOException: There is not enough space on the disk'), 'disk-full'],
    [log('java.io.IOException: 磁碟的空間不足。'), 'disk-full'],
    [log('java.io.IOException: 磁盘空间不足。'), 'disk-full'],
    [
      log('java.lang.OutOfMemoryError: unable to create native thread: possibly out of memory'),
      'not-enough-system-memory',
    ],
    [log('java.lang.OutOfMemoryError: GC overhead limit exceeded'), 'out-of-memory'],
    [
      log('Found duplicate mods:', "\tMod ID: 'jei' from mod files: jei-a.jar, jei-b.jar"),
      'mod-duplicate',
    ],
    [['Error: could not find java.dll'], 'java-missing'],
  ] as const)('%j is %s', (lines, cause) => {
    expect(explain([...lines]).cause).toBe(cause);
  });

  it('needs the server version to name the Java for old bytecode readers', () => {
    const lines = log(
      'java.lang.IllegalArgumentException: Unsupported class file major version 69',
    );
    expect(explain(lines).cause).toBe('unknown');
    expect(explain(lines, { version: '1.18.2' })).toMatchObject({
      cause: 'java-too-new',
      params: { required: 17, current: 25 },
    });
  });
});

describe('choosing the root cause', () => {
  it('reports a missing Java when the process never started', () => {
    expect(explain([], { spawnFailure: 'spawn java ENOENT' })).toEqual({
      cause: 'java-missing',
      params: {},
      excerpt: ['spawn java ENOENT'],
    });
  });

  it('blames the memory rather than the freeze it caused', () => {
    expect(
      explain([...read('watchdog-1.21.8'), ...read('plug-oom')], { stage: 'running' }).cause,
    ).toBe('out-of-memory');
  });

  it('raises the Java requirement to what the server version really needs', () => {
    expect(explain(read('old-paper-1.21.8-j8'), { version: '1.21.8' }).params.required).toBe(21);
  });

  it('ignores what players type', () => {
    const chat = [
      'java.lang.OutOfMemoryError: Java heap space',
      '**** FAILED TO BIND TO PORT!',
      'No space left on device',
      'A single server tick took 60.00 seconds (should be max 0.05)',
    ].map(text => `[12:00:00] [Server thread/INFO]: [Not Secure] <Steve> ${text}`);
    expect(explain(chat, { stage: 'running' }).cause).toBe('unknown');
  });

  it('names the mod found in the crash report', () => {
    const crashReport = [
      '---- Minecraft Crash Report ----',
      'Description: Ticking entity',
      '',
      'java.lang.NullPointerException: broken',
      '\tat TRANSFORMER/minecraft@1.20.1/net.minecraft.world.level.Level.tick(Level.java:1)',
      '\tat TRANSFORMER/badmod@1.0/demo.Bad.tick(Bad.java:10)',
      '-- System Details --',
      'Mod List: othermod.jar',
    ].join('\n');
    expect(explain([], { stage: 'running', crashReport })).toMatchObject({
      cause: 'mod-crash',
      params: { mod: 'badmod' },
      excerpt: [
        'java.lang.NullPointerException: broken',
        expect.stringContaining('badmod') as string,
      ],
    });
  });

  it('names the plugin whose file appears in the crash report', () => {
    const crashReport = [
      'java.lang.IllegalStateException: tick failed',
      '\tat Shop-1.jar/demo.Shop.run(Shop.java:9) ~[Shop-1.jar:?]',
    ].join('\n');
    expect(
      explain([], { stage: 'running', crashReport, modFiles: ['plugins/Shop-1.jar'] }),
    ).toMatchObject({
      cause: 'plugin-failed',
      params: { plugin: 'Shop-1.jar' },
    });
  });

  it('does not blame a plugin that failed earlier when a running server stops', () => {
    expect(explain(read('plug-dep'), { stage: 'running' }).cause).toBe('unknown');
  });

  it('does not blame a start-up problem the server already got past', () => {
    expect(explain(read('corrupt-both-1.8.9'), { stage: 'running' }).cause).toBe('unknown');
    expect(explain(read('yml-spigot'), { stage: 'running' }).cause).toBe('unknown');
  });

  it('recognises a freeze from the crash report alone', () => {
    const crashReport = 'Description: Watching Server\n\njava.lang.Error: Watchdog\n';
    expect(explain([], { stage: 'running', crashReport }).cause).toBe('watchdog');
  });

  it('shows the last errors when it does not know', () => {
    const lines = log('java.lang.IllegalStateException: odd');
    expect(explain(lines)).toEqual({
      cause: 'unknown',
      params: {},
      excerpt: ['java.lang.IllegalStateException: odd'],
    });
  });
});

describe('texts', () => {
  it.each(['zh-TW', 'zh-CN', 'en-US'] as const)('leave no blank values in %s', language => {
    const translate = createTranslator(language);
    for (const [name] of RECORDED) {
      const { cause, params } = explain(read(name));
      for (const part of ['title', 'what', 'next'] as const) {
        const complete = translate(`diagnosis.${cause}.${part}`, params);
        const blanked = complete.replace(/「」|“”|""|undefined| {2}/g, '');
        expect(complete, `${name} ${part}`).toBe(blanked);
      }
    }
  });
});
