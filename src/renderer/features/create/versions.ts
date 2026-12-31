import { useMemo, useState } from 'react';
import type { ErrorInfo } from '@shared/errors';
import type { CreatableKind, VersionOption } from '@shared/types';
import { useCall } from '../../lib/hooks';

const NO_VERSIONS: VersionOption[] = [];

const parts = (version: string): number[] => version.split('.').map(Number);

export const isRelease = (version: string): boolean => /^\d+\.\d+(\.\d+)?$/.test(version);

export const isAtLeast = (version: string, minimum: string): boolean => {
  const [a, b] = [parts(version), parts(minimum)];
  for (let index = 0; index < 3; index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return true;
};

export interface VersionChoice {
  version: string;
  versions: VersionOption[];
  loading: boolean;
  error: ErrorInfo | undefined;
  pick: (version: string) => void;
  reload: () => Promise<void>;
}

const suggest = (
  versions: VersionOption[],
  preferred: string | undefined,
  minimum: string | undefined,
): VersionOption | undefined => {
  const stable = versions.filter(({ channel }) => channel === 'stable');
  return (
    versions.find(({ id }) => id === preferred) ??
    (preferred !== undefined && preferred === minimum ? stable.at(-1) : stable[0]) ??
    versions[0]
  );
};

export const useVersionChoice = (
  kind: CreatableKind,
  { preferred, minimum }: { preferred?: string | undefined; minimum?: string | undefined } = {},
): VersionChoice => {
  const { data, error, loading, reload } = useCall('servers.versions', { kind });
  const [picked, setPicked] = useState<{ version: string; preferred: string | undefined }>();
  const versions = useMemo(
    () => (data ?? NO_VERSIONS).filter(({ id }) => minimum === undefined || isAtLeast(id, minimum)),
    [data, minimum],
  );
  const kept = versions.find(({ id }) => picked?.version === id && picked.preferred === preferred);
  return {
    version: loading ? '' : ((kept ?? suggest(versions, preferred, minimum))?.id ?? ''),
    versions,
    loading,
    error,
    pick: version => setPicked({ version, preferred }),
    reload,
  };
};
