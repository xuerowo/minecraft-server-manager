import { describe, expect, test } from 'vitest';
import { evaluateFirewall, type FirewallSnapshot } from '@lib/network/firewall';

const JAVA = 'C:\\Java\\bin\\java.exe';
const PORT = 25_565;
const rule = (fields: string): string => `v2.33|Active=TRUE|Dir=In|${fields}|Name=x|`;
const allowJava = rule(`Action=Allow|Protocol=6|Profile=Private|App=c:\\java\\BIN\\java.exe`);
const on = { enabled: 1, inbound: null, blockAll: null };

const snapshot = (changes: Partial<FirewallSnapshot> = {}): FirewallSnapshot => ({
  programs: [JAVA],
  connections: [
    { name: 'Radmin VPN', profile: 0 },
    { name: 'Wi-Fi', profile: 1 },
  ],
  policies: { PublicProfile: [on], StandardProfile: [on], DomainProfile: [on] },
  rules: [],
  ...changes,
});
const evaluate = (changes?: Partial<FirewallSnapshot>, name = 'Wi-Fi') =>
  evaluateFirewall(snapshot(changes), PORT, name);

describe('Windows 防火牆判斷', () => {
  test('沒有任何規則時預設擋下', () => expect(evaluate()).toBe('blocked'));
  test('程式規則允許', () => expect(evaluate({ rules: [allowJava] })).toBe('allowed'));
  test('規則只適用別種網路時仍擋下', () =>
    expect(evaluate({ rules: [allowJava] }, 'Radmin VPN')).toBe('blocked'));
  test('封鎖規則優先', () =>
    expect(evaluate({ rules: [allowJava, rule(`Action=Block|Protocol=6|App=${JAVA}`)] })).toBe(
      'blocked',
    ));
  test('連接埠範圍規則允許', () =>
    expect(evaluate({ rules: [rule('Action=Allow|Protocol=6|LPort2_10=25560-25570')] })).toBe(
      'allowed',
    ));
  test.each([
    'Action=Allow|Protocol=17|LPort=25565',
    'Action=Allow|Protocol=6|LPort=25566',
    `Action=Allow|Protocol=6|App=${JAVA}|RA4=LocalSubnet`,
    'Action=Allow|Protocol=6|App=C:\\other.exe',
  ])('不相符的規則不算：%s', fields => expect(evaluate({ rules: [rule(fields)] })).toBe('blocked'));
  test('防火牆關閉', () =>
    expect(evaluate({ policies: { StandardProfile: [{ ...on, enabled: 0 }] } })).toBe('allowed'));
  test('封鎖所有連入連線', () =>
    expect(
      evaluate({ rules: [allowJava], policies: { StandardProfile: [{ ...on, blockAll: 1 }] } }),
    ).toBe('blocked'));
  test('群組原則優先於本機設定', () =>
    expect(evaluate({ policies: { StandardProfile: [{ ...on, enabled: 0 }, on] } })).toBe(
      'allowed',
    ));
  test('找不到監聽的程式或網路時不亂猜', () => {
    expect(evaluate({ programs: [] })).toBe('unknown');
    expect(evaluate({ connections: [] })).toBe('unknown');
  });
});
