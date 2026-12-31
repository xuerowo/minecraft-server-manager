import type { Language } from '../types';
import { enUS } from './en-US';
import { zhCN } from './zh-CN';
import { zhTW } from './zh-TW';
import type { ui } from './zh-TW/ui';

export type Messages = typeof zhTW;
export type UiSection = keyof typeof ui;

type Leaves<T> = T extends string
  ? ''
  : { [K in keyof T & string]: Leaves<T[K]> extends '' ? K : `${K}.${Leaves<T[K]>}` }[keyof T &
      string];

export type MessageKey = Leaves<Messages>;
export type MessageParams = Record<string, string | number>;

export const dictionaries: Record<Language, Messages> = {
  'zh-TW': zhTW,
  'zh-CN': zhCN,
  'en-US': enUS,
};

export const LANGUAGE_NAMES: Record<Language, string> = {
  'zh-TW': '繁體中文',
  'zh-CN': '简体中文',
  'en-US': 'English',
};

export type Translate = (key: MessageKey, params?: MessageParams) => string;

export const createTranslator = (language: Language): Translate => {
  const dictionary = dictionaries[language];
  return (key, params = {}) => {
    const template = key
      .split('.')
      .reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        dictionary,
      ) as string;
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name] ?? ''));
  };
};
