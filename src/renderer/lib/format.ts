import { useMemo } from 'react';
import type { Language } from '@shared/types';
import { useLanguage } from './i18n';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const MINUTE = 60_000;
const DAY = 86_400_000;

export const formatBytes = (bytes: number): string => {
  const power = Math.min(
    UNITS.length - 1,
    Math.max(0, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024))),
  );
  const value = bytes / 1024 ** power;
  return `${value >= 100 || power === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[power]}`;
};

export const formatMemory = (megabytes: number): string => formatBytes(megabytes * 1024 * 1024);

const createFormatters = (language: Language) => {
  const time = new Intl.DateTimeFormat(language, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const seconds = new Intl.DateTimeFormat(language, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const day = new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric' });
  const month = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long' });
  const full = new Intl.DateTimeFormat(language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  });
  const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const unit = (name: 'hour' | 'minute' | 'second', value: number): string =>
    new Intl.NumberFormat(language, { style: 'unit', unit: name, unitDisplay: 'long' }).format(
      value,
    );

  const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

  return {
    time: (at: number) => time.format(at),
    clock: (at: number) => seconds.format(at),
    full: (at: number) => full.format(at),
    number: (value: number) => new Intl.NumberFormat(language).format(value),
    compact: (value: number) =>
      new Intl.NumberFormat(language, { notation: 'compact' }).format(value),
    ago: (at: number): string => {
      const days = Math.round((startOfDay(Date.now()) - startOfDay(at)) / DAY);
      if (days === 0) return relative.format(0, 'day');
      if (days > 0 && days < 7) return relative.format(-days, 'day');
      return days < 330 ? day.format(at) : month.format(at);
    },
    moment: (at: number): string =>
      startOfDay(at) === startOfDay(Date.now()) ? time.format(at) : full.format(at),
    duration: (milliseconds: number): string => {
      const minutes = Math.floor(milliseconds / MINUTE);
      if (minutes < 1) return unit('second', Math.max(0, Math.round(milliseconds / 1000)));
      const hours = Math.floor(minutes / 60);
      return hours === 0
        ? unit('minute', minutes)
        : `${unit('hour', hours)} ${unit('minute', minutes % 60)}`;
    },
  };
};

export const useFormat = (): ReturnType<typeof createFormatters> => {
  const language = useLanguage();
  return useMemo(() => createFormatters(language), [language]);
};
