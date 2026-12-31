import { Search, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  isValidProperty,
  propertiesFor,
  selectedOption,
  type PropertyDefinition,
} from '@shared/properties';
import type { PropertyValues, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useBusy, useDraft, type Loaded } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, draftOf, say } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, IconButton, Input, Select, Switch } from '../../ui/controls';
import { Empty, Failed } from '../../ui/states';
import css from './Settings.module.css';

const NO_CHANGES: Record<string, string> = {};

interface RowProps {
  label: string;
  name: string;
  help?: string | undefined;
  value: string;
  definition?: PropertyDefinition | undefined;
  changed: boolean;
  onChange: (value: string) => void;
}

const PropertyRow = ({ label, name, help, value, definition, changed, onChange }: RowProps) => {
  const t = useText();
  const valid = !definition || isValidProperty(definition, value);
  const chosen = definition && selectedOption(definition, value);
  const isDefault =
    !definition || value === definition.default || chosen?.value === definition.default;
  return (
    <li className={classes(css.property, changed && css.changed)}>
      <div>
        <b>{label}</b>
        <code>{name}</code>
        {help && <p>{help}</p>}
        {definition?.creationOnly && <p className={page.warn}>{t('settings.creationOnly')}</p>}
        {!valid && (
          <p className={page.bad} role="alert">
            {definition?.type === 'integer'
              ? t('settings.outOfRange', { min: definition.min ?? '', max: definition.max ?? '' })
              : t('settings.invalid')}
          </p>
        )}
      </div>
      <div className={css.control}>
        {!isDefault && (
          <IconButton
            icon={Undo2}
            label={t('settings.resetValue')}
            onClick={() => onChange(definition.default)}
          />
        )}
        {definition?.type === 'boolean' ? (
          <Switch
            label={label}
            checked={value === 'true'}
            onChange={checked => onChange(String(checked))}
          />
        ) : definition?.type === 'enum' ? (
          <Select
            label={label}
            value={chosen?.value ?? value}
            placeholder={value}
            onChange={onChange}
            options={definition.options.map(option => ({
              value: option.value,
              label: t(`properties.options.${option.id}`),
            }))}
          />
        ) : (
          <Input
            aria-label={label}
            className={definition?.type === 'integer' ? 'num' : ''}
            inputMode={definition?.type === 'integer' ? 'numeric' : 'text'}
            value={value}
            invalid={!valid}
            placeholder={t('settings.empty')}
            onChange={event => onChange(event.target.value)}
          />
        )}
      </div>
    </li>
  );
};

const GameForm = (props: {
  server: ServerSummary;
  data: PropertyValues;
  onSaved: () => Promise<void>;
}) => {
  const { server, data, onSaved } = props;
  const t = useText();
  const [draft, setDraft] = useDraft<Record<string, string>>(server.id, 'game');
  const changes = draft ?? NO_CHANGES;
  const [query, setQuery] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [busy, run] = useBusy();
  const catalog = useMemo(() => propertiesFor(data.version, Object.keys(data.values)), [data]);
  const needle = query.trim().toLowerCase();

  const originalOf = (item: PropertyDefinition): string => data.values[item.key] ?? item.default;
  const edit = (key: string, original: string, value: string): void => {
    const { [key]: _previous, ...rest } = changes;
    const next = value === original ? rest : { ...rest, [key]: value };
    setDraft(Object.keys(next).length > 0 ? next : undefined);
  };

  const found = (key: string, label = '', help = ''): boolean =>
    [key, label, help].some(text => text.toLowerCase().includes(needle));

  const sections = catalog.sections
    .map(({ group, items }) => ({
      group,
      items: items.filter(({ id, key, secret, advanced: rare }) => {
        if (secret) return false;
        if (needle)
          return found(key, t(`properties.items.${id}.label`), t(`properties.items.${id}.help`));
        return advanced || !rare || changes[key] !== undefined;
      }),
    }))
    .filter(section => section.items.length > 0);
  const others = needle || advanced ? catalog.unlisted.filter(key => found(key)) : [];

  const definitions = new Map(
    catalog.sections.flatMap(({ items }) => items.map(item => [item.key, item] as const)),
  );
  const count = Object.keys(changes).length;
  const valid = Object.entries(changes).every(([key, value]) => {
    const definition = definitions.get(key);
    return !definition || isValidProperty(definition, value);
  });

  const save = (): Promise<void> =>
    run(async () => {
      if (!(await attempt(call('server.set-properties', { id: server.id, changes })))) return;
      say(t(server.state === 'stopped' ? 'settings.saved' : 'settings.savedLater'));
      await onSaved();
      const now = Object.entries((draftOf(server.id, 'game') as typeof draft) ?? {});
      const later = now.filter(([key, value]) => changes[key] !== value);
      setDraft(later.length > 0 ? Object.fromEntries(later) : undefined);
    });

  return (
    <>
      <div className={page.head}>
        <div className={css.search}>
          <Search size={16} />
          <Input
            value={query}
            placeholder={t('settings.search')}
            aria-label={t('settings.search')}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
        <label className={css.inlineToggle}>
          {t('settings.advanced')}
          <Switch label={t('settings.advanced')} checked={advanced} onChange={setAdvanced} />
        </label>
      </div>
      {sections.length === 0 && others.length === 0 && <Empty>{t('settings.noMatch')}</Empty>}
      {sections.map(({ group, items }) => (
        <div key={group} className={css.group}>
          <h3>{t(`properties.groups.${group}`)}</h3>
          <ul>
            {items.map(item => (
              <PropertyRow
                key={item.key}
                name={item.key}
                label={t(`properties.items.${item.id}.label`)}
                help={t(`properties.items.${item.id}.help`)}
                definition={item}
                value={changes[item.key] ?? originalOf(item)}
                changed={changes[item.key] !== undefined}
                onChange={value => edit(item.key, originalOf(item), value)}
              />
            ))}
          </ul>
        </div>
      ))}
      {others.length > 0 && (
        <div className={css.group}>
          <h3>{t('settings.other')}</h3>
          <ul>
            {others.map(key => (
              <PropertyRow
                key={key}
                name=""
                label={key}
                value={changes[key] ?? data.values[key] ?? ''}
                changed={changes[key] !== undefined}
                onChange={value => edit(key, data.values[key] ?? '', value)}
              />
            ))}
          </ul>
        </div>
      )}
      {count > 0 && (
        <div className={css.saveBar} role="status">
          <span>{t('settings.unsaved', { count })}</span>
          <Button tone="quiet" onClick={() => setDraft(undefined)}>
            {t('common.discard')}
          </Button>
          <Button tone="primary" busy={busy} disabled={!valid} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </>
  );
};

export const GameSettings = ({
  server,
  properties: { data, error, reload },
}: {
  server: ServerSummary;
  properties: Loaded<PropertyValues>;
}) => {
  const t = useText();
  return (
    <section className={page.section}>
      <div className={page.head}>
        <h2>{t('settings.game')}</h2>
        <p>{t('settings.gameHint')}</p>
      </div>
      {error && <Failed error={error} onRetry={() => void reload()} />}
      {data && <GameForm server={server} data={data} onSaved={reload} />}
    </section>
  );
};
