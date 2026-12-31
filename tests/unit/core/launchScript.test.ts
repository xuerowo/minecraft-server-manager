import { describe, expect, test } from 'vitest';
import {
  applyLaunchSettings,
  DEFAULT_COMMAND,
  parseScript,
  renderScript,
  toLaunchSettings,
} from '@lib/launchScript';

const env = { LOCALAPPDATA: 'C:\\Users\\小明\\AppData\\Local' };

describe('啟動腳本', () => {
  test('讀取舊版產生的腳本', () => {
    const command = parseScript(
      '@echo off\ntitle Minecraft Server\njava  -Xms1G -Xmx2G -jar server.jar nogui\npause',
    );
    expect(command).toEqual({
      java: 'java',
      jvmArgs: ['-Xms1G', '-Xmx2G'],
      target: ['-jar', 'server.jar'],
      programArgs: ['nogui'],
    });
    expect(toLaunchSettings(command)).toEqual({
      minMemoryMb: 1024,
      maxMemoryMb: 2048,
      javaArgs: '',
    });
  });

  test('改記憶體時只動 Java 那一行', () => {
    const original =
      '@echo off\r\nrem 我的備註\r\n  java -Xmx2G -XX:+UseG1GC -jar server.jar --nogui\r\npause';
    const command = applyLaunchSettings(parseScript(original), {
      minMemoryMb: 1024,
      maxMemoryMb: 6144,
      javaArgs: '-XX:+UseG1GC',
    });
    expect(renderScript(command, original)).toBe(
      '@echo off\r\nrem 我的備註\r\n  java -XX:+UseG1GC -Xms1024M -Xmx6144M -jar server.jar --nogui\r\npause',
    );
  });

  test('含空白、百分號與中文使用者資料夾的路徑可以來回轉換', () => {
    process.env.LOCALAPPDATA ??= env.LOCALAPPDATA;
    const java = `${process.env.LOCALAPPDATA}\\Worldstead\\java\\21\\bin\\java.exe`;
    const command = { ...DEFAULT_COMMAND, java, jvmArgs: ['-Dname=100% pure', '-Xmx2G'] };
    const script = renderScript(command, null);
    expect(script).toContain('"%LOCALAPPDATA%\\Worldstead\\java\\21\\bin\\java.exe"');
    expect(parseScript(script)).toEqual(command);
  });

  test('支援 Forge 的參數檔寫法', () => {
    const command = parseScript(
      'java @user_jvm_args.txt @libraries/net/neoforged/neoforge/21.1/win_args.txt %*',
    );
    expect(command.jvmArgs).toEqual(['@user_jvm_args.txt']);
    expect(command.target).toEqual(['@libraries/net/neoforged/neoforge/21.1/win_args.txt']);
  });

  test.each([
    [
      '最大記憶體小於最小',
      { minMemoryMb: 4096, maxMemoryMb: 2048, javaArgs: '' },
      'memory-invalid',
    ],
    [
      '在參數裡夾帶另一個 -jar',
      { minMemoryMb: 1024, maxMemoryMb: 2048, javaArgs: '-jar evil.jar' },
      'launch-script-invalid',
    ],
  ])('拒絕%s', (_name, settings, code) => {
    expect(() => applyLaunchSettings(DEFAULT_COMMAND, settings)).toThrow(code);
  });

  test('變數未定義時說明原因而不是亂猜', () => {
    expect(() => parseScript('java -Xmx%MEM_NOT_SET% -jar server.jar')).toThrow(
      'launch-script-invalid',
    );
  });
});
