import { RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ErrorInfo } from '@shared/errors';
import { useErrorText, useText } from '../lib/i18n';
import page from '../styles/page.module.css';
import { Button, Spinner } from './controls';

export const Loading = () => {
  const t = useText();
  return (
    <div className={page.empty} role="status">
      <span className={page.inline}>
        <Spinner />
        {t('common.loading')}
      </span>
    </div>
  );
};

export const Failed = ({ error, onRetry }: { error: ErrorInfo; onRetry: () => void }) => {
  const t = useText();
  const errorText = useErrorText();
  return (
    <div className={page.empty} role="alert">
      <p>{errorText(error)}</p>
      <Button icon={RotateCw} onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
};

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className={page.empty}>{children}</div>
);
