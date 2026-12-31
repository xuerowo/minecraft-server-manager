import { AppError } from '@shared/errors';
import { isValidProperty, propertiesFor, type PropertyDefinition } from '@shared/properties';
import type { PropertyValues } from '@shared/types';
import { readProperties, updateProperties } from '../propertiesFile';
import type { ManagedServer } from './ManagedServer';
import type { ServerManager } from './ServerManager';

const KEY = /^[a-z][a-z0-9.-]*$/i;
const SECRET = /password|secret/i;

export class PropertiesService {
  constructor(private readonly manager: ServerManager) {
    manager.on('exit', server => void this.reapply(server));
  }

  async read(id: string): Promise<PropertyValues> {
    const server = this.manager.get(id);
    const values = {
      ...(await readProperties(server.directory)).entries(),
      ...server.meta.data.pendingProperties,
    };
    for (const key of Object.keys(values)) if (SECRET.test(key)) delete values[key];
    return { values, version: server.facts.version };
  }

  async write(id: string, changes: Record<string, string>): Promise<void> {
    const server = this.manager.get(id);
    const known = this.definitions(server.facts.version);
    for (const [key, value] of Object.entries(changes)) {
      const definition = known.get(key);
      const valid =
        KEY.test(key) && !SECRET.test(key) && (!definition || isValidProperty(definition, value));
      if (!valid) throw new AppError('property-invalid', { key, value });
    }
    if (server.state !== 'stopped') {
      await server.meta.update({
        pendingProperties: { ...server.meta.data.pendingProperties, ...changes },
      });
      server.restartNeeded = true;
    }
    await updateProperties(server.directory, changes);
    if (server.state === 'stopped') await server.refreshFacts();
    else this.manager.publish(server);
  }

  private definitions(version: string): Map<string, PropertyDefinition> {
    return new Map(
      propertiesFor(version).sections.flatMap(({ items }) => items.map(item => [item.key, item])),
    );
  }

  private async reapply(server: ManagedServer): Promise<void> {
    const { pendingProperties } = server.meta.data;
    if (Object.keys(pendingProperties).length === 0) return;
    await updateProperties(server.directory, pendingProperties);
    await server.meta.update({ pendingProperties: {} });
    await server.refreshFacts();
  }
}
