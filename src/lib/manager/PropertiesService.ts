import { AppError } from '@shared/errors';
import { isValidProperty, propertiesFor, type PropertyDefinition } from '@shared/properties';
import type { PropertyValues } from '@shared/types';
import { assertWorldName } from '../layout';
import { readProperties, updateProperties } from '../propertiesFile';
import type { ServerManager } from './ServerManager';

const KEY = /^[a-z][a-z0-9.-]*$/i;
const SECRET = /password|secret/i;

export class PropertiesService {
  constructor(private readonly manager: ServerManager) {}

  async read(id: string): Promise<PropertyValues> {
    const server = this.manager.get(id);
    const values = {
      ...(await readProperties(server.directory)).entries(),
      ...server.meta.data.pendingProperties,
    };
    for (const key of Object.keys(values)) if (SECRET.test(key)) delete values[key];
    return { values, version: server.facts.version };
  }

  write(id: string, changes: Record<string, string>): Promise<void> {
    return this.manager.edit(id, async server => {
      this.validate(server.facts.version, changes);
      const pendingProperties = { ...server.meta.data.pendingProperties, ...changes };
      if (server.state === 'stopped') {
        await updateProperties(server.directory, pendingProperties);
        await server.meta.update({ pendingProperties: {} });
        await server.refreshFacts();
        return;
      }
      await server.meta.update({ pendingProperties });
      await updateProperties(server.directory, changes);
      server.restartNeeded = true;
      this.manager.publish(server);
    });
  }

  private validate(version: string, changes: Record<string, string>): void {
    const known = this.definitions(version);
    for (const [key, value] of Object.entries(changes)) {
      if (key === 'level-name') assertWorldName(value);
      const definition = known.get(key);
      const valid =
        KEY.test(key) && !SECRET.test(key) && (!definition || isValidProperty(definition, value));
      if (!valid) throw new AppError('property-invalid', { key, value });
    }
  }

  private definitions(version: string): Map<string, PropertyDefinition> {
    return new Map(
      propertiesFor(version).sections.flatMap(({ items }) => items.map(item => [item.key, item])),
    );
  }
}
