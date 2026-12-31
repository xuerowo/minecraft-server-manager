import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { useErrorText, useText } from '../lib/i18n';
import { dismissToast, useStore } from '../lib/store';
import { classes, IconButton } from './controls';
import css from './Toasts.module.css';

export const Toasts = () => {
  const t = useText();
  const errorText = useErrorText();
  const toasts = useStore(state => state.toasts);
  return (
    <div className={css.stack} role="status">
      {toasts.map(toast => {
        const Icon = toast.tone === 'error' ? CircleAlert : CircleCheck;
        return (
          <div key={toast.key} className={classes(css.toast, toast.tone === 'error' && css.error)}>
            <Icon size={18} />
            <p>{'error' in toast ? errorText(toast.error) : toast.text}</p>
            <IconButton
              icon={X}
              label={t('common.close')}
              onClick={() => dismissToast(toast.key)}
            />
          </div>
        );
      })}
    </div>
  );
};
