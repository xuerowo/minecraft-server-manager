import { z } from 'zod';
import { runPowerShell } from './system-tool';

export type FirewallVerdict = 'allowed' | 'blocked' | 'unknown';

const PROFILES = ['Public', 'Private', 'Domain'] as const;
type Profile = (typeof PROFILES)[number];

const LOCAL_POLICY =
  'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy';
const GROUP_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\WindowsFirewall';
const PROFILE_KEYS: Record<Profile, string> = {
  Public: 'PublicProfile',
  Private: 'StandardProfile',
  Domain: 'DomainProfile',
};
const TCP = '6';
const DESCRIPTIVE_FIELDS = new Set(['Name', 'Desc', 'EmbedCtxt', 'Edge', 'Defer']);
const MATCHED_FIELDS = new Set(['Action', 'Active', 'Dir', 'Protocol', 'Profile', 'App']);

const profileSchema = z.object({
  enabled: z.number().nullable(),
  inbound: z.number().nullable(),
  blockAll: z.number().nullable(),
});

const snapshotSchema = z.object({
  programs: z.array(z.string()),
  connections: z.array(z.object({ name: z.string(), profile: z.number() })),
  policies: z.record(z.string(), z.array(profileSchema)),
  rules: z.array(z.string()),
});

export type FirewallSnapshot = z.infer<typeof snapshotSchema>;

const snapshotScript = (port: number): string => `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$roots = '${GROUP_POLICY}', '${LOCAL_POLICY}'
$rules = foreach ($root in $roots) {
  $key = Get-Item "$root\\FirewallRules"
  if ($key) { $key.GetValueNames() | ForEach-Object { [string]$key.GetValue($_) } | Where-Object { $_ -match '\\|Active=TRUE\\|' -and $_ -match '\\|Dir=In\\|' } }
}
$policies = @{}
foreach ($name in '${Object.values(PROFILE_KEYS).join("', '")}') {
  $policies[$name] = @(foreach ($root in $roots) {
    $key = Get-Item "$root\\$name"
    if ($key) { @{ enabled = $key.GetValue('EnableFirewall'); inbound = $key.GetValue('DefaultInboundAction'); blockAll = $key.GetValue('DoNotAllowExceptions') } }
  })
}
$owners = Get-NetTCPConnection -State Listen -LocalPort ${port} | Select-Object -ExpandProperty OwningProcess -Unique
$programs = $owners | ForEach-Object { (Get-Process -Id $_).Path } | Where-Object { $_ }
$connections = Get-NetConnectionProfile | ForEach-Object { @{ name = $_.InterfaceAlias; profile = [int]$_.NetworkCategory } }
@{ programs = @($programs); connections = @($connections); policies = $policies; rules = @($rules) } | ConvertTo-Json -Depth 5 -Compress
`;

export const readFirewall = async (port: number): Promise<FirewallSnapshot> =>
  snapshotSchema.parse(JSON.parse(await runPowerShell(snapshotScript(port))));

const expandVariables = (path: string): string =>
  path.replace(/%([^%]+)%/g, (match, name: string) => process.env[name] ?? match);

const samePath = (a: string, b: string): boolean =>
  expandVariables(a).toLowerCase() === b.toLowerCase();

const portMatches = (expression: string, port: number): boolean => {
  const [from, to = from] = expression.split('-').map(Number);
  return from !== undefined && to !== undefined && port >= from && port <= to;
};

const appliesTo = (rule: string, profile: Profile, program: string, port: number): boolean => {
  const fields = rule
    .split('|')
    .filter(part => part.includes('='))
    .map((part): [string, string] => {
      const split = part.indexOf('=');
      return [part.slice(0, split), part.slice(split + 1)];
    });
  const valuesOf = (name: string): string[] =>
    fields.filter(([field]) => field === name).map(([, value]) => value);
  const isPortField = (name: string): boolean => name.startsWith('LPort');

  const hasOtherConditions = fields.some(
    ([name]) => !DESCRIPTIVE_FIELDS.has(name) && !MATCHED_FIELDS.has(name) && !isPortField(name),
  );
  const matches = (name: string, test: (value: string) => boolean): boolean => {
    const values = valuesOf(name);
    return values.length === 0 || values.some(test);
  };
  const ports = fields.filter(([name]) => isPortField(name)).map(([, value]) => value);

  return (
    !hasOtherConditions &&
    matches('Protocol', value => value === TCP) &&
    matches('Profile', value => value === profile) &&
    matches('App', value => samePath(value, program)) &&
    (ports.length === 0 || ports.some(value => portMatches(value, port)))
  );
};

const effectiveSetting = (
  policies: z.infer<typeof profileSchema>[],
  name: keyof z.infer<typeof profileSchema>,
): number | null => policies.find(policy => policy[name] !== null)?.[name] ?? null;

export const evaluateFirewall = (
  snapshot: FirewallSnapshot,
  port: number,
  interfaceName?: string,
): FirewallVerdict => {
  const connection =
    snapshot.connections.find(({ name }) => name === interfaceName) ?? snapshot.connections[0];
  const profile = connection && PROFILES[connection.profile];
  if (!profile) return 'unknown';

  const policies = snapshot.policies[PROFILE_KEYS[profile]] ?? [];
  if (effectiveSetting(policies, 'enabled') === 0) return 'allowed';
  if (effectiveSetting(policies, 'blockAll') === 1) return 'blocked';

  const [program] = snapshot.programs;
  if (!program) return 'unknown';
  const matching = snapshot.rules.filter(rule => appliesTo(rule, profile, program, port));
  if (matching.some(rule => rule.includes('|Action=Block|'))) return 'blocked';
  if (matching.some(rule => rule.includes('|Action=Allow|'))) return 'allowed';
  return effectiveSetting(policies, 'inbound') === 0 ? 'allowed' : 'blocked';
};
