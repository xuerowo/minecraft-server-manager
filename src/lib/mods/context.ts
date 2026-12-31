import { join } from 'node:path';

export type ModServerKind = 'fabric' | 'paper';

export interface ModsContext {
  serverDir: string;
  kind: ModServerKind;
  version: string;
}

export const LOADERS: Record<ModServerKind, readonly string[]> = {
  fabric: ['fabric'],
  paper: ['paper', 'spigot', 'bukkit'],
};

export const modsFolder = ({ serverDir, kind }: ModsContext): string =>
  join(serverDir, kind === 'fabric' ? 'mods' : 'plugins');
