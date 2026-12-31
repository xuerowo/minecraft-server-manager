import { X } from 'lucide-react';
import { Dialog as Radix } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { useText } from '../lib/i18n';
import { classes, IconButton } from './controls';
import css from './Dialog.module.css';

export const Dialog = (props: {
  title: string;
  lead?: ReactNode;
  wide?: boolean;
  onClose?: () => void;
  actions?: ReactNode;
  children?: ReactNode;
}) => {
  const t = useText();
  const [opener] = useState(() => document.activeElement);
  return (
    <Radix.Root open onOpenChange={open => !open && props.onClose?.()}>
      <Radix.Portal>
        <Radix.Overlay className={css.overlay}>
          <Radix.Content
            className={classes(css.panel, props.wide && css.wide)}
            {...(props.lead ? {} : { 'aria-describedby': undefined })}
            onEscapeKeyDown={event => !props.onClose && event.preventDefault()}
            onCloseAutoFocus={event => {
              event.preventDefault();
              const target = opener?.isConnected
                ? opener
                : document.querySelector('[role="tab"][aria-selected="true"]');
              if (target instanceof HTMLElement) target.focus();
            }}
            onPointerDownOutside={event => event.preventDefault()}
          >
            <header className={css.head}>
              <Radix.Title>{props.title}</Radix.Title>
              {props.onClose && (
                <IconButton icon={X} label={t('common.close')} onClick={props.onClose} />
              )}
            </header>
            {props.lead && (
              <Radix.Description asChild>
                <p className={css.lead}>{props.lead}</p>
              </Radix.Description>
            )}
            {props.children}
            {props.actions && <footer className={css.actions}>{props.actions}</footer>}
          </Radix.Content>
        </Radix.Overlay>
      </Radix.Portal>
    </Radix.Root>
  );
};
