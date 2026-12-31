import { useMemo } from 'react';
import type { ErrorInfo } from '@shared/errors';
import { createTranslator, dictionaries, type Translate } from '@shared/i18n';
import type { DiagnosisCause, Language } from '@shared/types';
import { useStore } from './store';

const HTML_LANGUAGE: Record<Language, string> = {
  'zh-TW': 'zh-Hant',
  'zh-CN': 'zh-Hans',
  'en-US': 'en',
};

const browserLanguage = (): Language =>
  /^zh/i.test(navigator.language)
    ? /cn|sg|hans/i.test(navigator.language)
      ? 'zh-CN'
      : 'zh-TW'
    : 'en-US';

export const useLanguage = (): Language =>
  useStore(state => state.status?.settings.language) ?? browserLanguage();

export const applyLanguage = (language: Language): void => {
  document.documentElement.lang = HTML_LANGUAGE[language];
};

export const useText = (): Translate => {
  const language = useLanguage();
  return useMemo(() => createTranslator(language), [language]);
};

export const useErrorText = (): ((error: ErrorInfo) => string) => {
  const language = useLanguage();
  return useMemo(() => {
    const { diagnosis, errors, map, mods, network } = dictionaries[language];
    const texts: Record<string, string> = {
      ...errors,
      ...map.errors,
      ...mods.errors,
      ...network.errors,
    };
    const explain = (value: string | number | undefined): string =>
      Object.hasOwn(diagnosis, value ?? '')
        ? diagnosis[value as DiagnosisCause].title
        : String(value ?? '');
    return ({ code, params }) =>
      (texts[code] ?? errors.unexpected).replace(/\{(\w+)\}/g, (_match, name: string) =>
        name === 'cause' ? explain(params.cause) : String(params[name] ?? ''),
      );
  }, [language]);
};
