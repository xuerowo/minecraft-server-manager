import { Check, ChevronDown, ChevronUp, LoaderCircle, type LucideIcon } from 'lucide-react';
import {
  Checkbox as RadixCheckbox,
  DropdownMenu,
  Select as RadixSelect,
  Switch as RadixSwitch,
  ToggleGroup,
} from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import css from './controls.module.css';

export const classes = (...names: (string | false | undefined | null)[]): string =>
  names.filter(Boolean).join(' ');

interface ButtonProps extends ComponentProps<'button'> {
  tone?: 'plain' | 'primary' | 'danger' | 'quiet' | 'glass';
  icon?: LucideIcon;
  busy?: boolean;
  large?: boolean;
}

export const Button = ({
  tone = 'plain',
  icon: Icon,
  busy,
  large,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) => (
  <button
    type="button"
    {...rest}
    disabled={disabled || busy}
    className={classes(css.button, tone !== 'plain' && css[tone], large && css.large, className)}
  >
    {busy ? (
      <LoaderCircle size={17} className={css.spin} />
    ) : (
      Icon && <Icon size={17} strokeWidth={2.1} />
    )}
    {children}
  </button>
);

interface IconButtonProps extends ComponentProps<'button'> {
  icon: LucideIcon;
  label: string;
}

export const IconButton = ({ icon: Icon, label, className, ...rest }: IconButtonProps) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    {...rest}
    className={classes(css.button, css.quiet, css.icon, className)}
  >
    <Icon size={18} />
  </button>
);

export const Spinner = ({ size = 18 }: { size?: number }) => (
  <LoaderCircle size={size} className={css.spin} aria-hidden />
);

export const Switch = (props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
}) => (
  <RadixSwitch.Root
    className={css.switch}
    checked={props.checked}
    onCheckedChange={props.onChange}
    aria-label={props.label}
    disabled={props.disabled}
    id={props.id}
  />
);

export const Checkbox = (props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) => {
  const id = useId();
  return (
    <label className={css.checkbox} htmlFor={id}>
      <RadixCheckbox.Root
        id={id}
        checked={props.checked}
        disabled={props.disabled}
        onCheckedChange={value => props.onChange(value === true)}
      >
        <RadixCheckbox.Indicator>
          <Check size={13} strokeWidth={3.2} />
        </RadixCheckbox.Indicator>
      </RadixCheckbox.Root>
      <span>{props.children}</span>
    </label>
  );
};

export const Input = ({
  className,
  invalid,
  ...rest
}: ComponentProps<'input'> & { invalid?: boolean }) => (
  <input
    spellCheck={false}
    autoComplete="off"
    {...rest}
    aria-invalid={invalid}
    className={classes(css.input, className)}
  />
);

export interface Option {
  value: string;
  label: string;
  note?: string;
  disabled?: boolean;
}

export const Select = (props: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
}) => (
  <RadixSelect.Root
    value={props.value}
    onValueChange={props.onChange}
    {...(props.disabled === undefined ? {} : { disabled: props.disabled })}
  >
    <RadixSelect.Trigger className={css.select} aria-label={props.label} id={props.id}>
      <RadixSelect.Value placeholder={props.placeholder} />
      <ChevronDown size={16} />
    </RadixSelect.Trigger>
    <RadixSelect.Portal>
      <RadixSelect.Content
        className={css.popup}
        position="popper"
        sideOffset={5}
        collisionPadding={12}
      >
        <RadixSelect.ScrollUpButton className={css.scrollHint}>
          <ChevronUp size={15} />
        </RadixSelect.ScrollUpButton>
        <RadixSelect.Viewport>
          {props.options.map(option => (
            <RadixSelect.Item
              key={option.value}
              value={option.value}
              className={css.option}
              {...(option.disabled ? { disabled: true } : {})}
            >
              <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
              {option.note && <small>{option.note}</small>}
            </RadixSelect.Item>
          ))}
        </RadixSelect.Viewport>
        <RadixSelect.ScrollDownButton className={css.scrollHint}>
          <ChevronDown size={15} />
        </RadixSelect.ScrollDownButton>
      </RadixSelect.Content>
    </RadixSelect.Portal>
  </RadixSelect.Root>
);

export type MenuEntry =
  | { label: string; icon: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean }
  | 'separator';

export const Menu = ({ trigger, entries }: { trigger: ReactNode; entries: MenuEntry[] }) => (
  <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className={css.popup} align="end" sideOffset={5} collisionPadding={12}>
        {entries.map((entry, index) =>
          entry === 'separator' ? (
            <DropdownMenu.Separator key={index} className={css.separator} />
          ) : (
            <DropdownMenu.Item
              key={entry.label}
              className={classes(css.option, entry.danger && css.optionDanger)}
              onSelect={entry.onSelect}
              {...(entry.disabled ? { disabled: true } : {})}
            >
              <entry.icon size={16} />
              {entry.label}
            </DropdownMenu.Item>
          ),
        )}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
);

export const Segments = <Value extends string>(props: {
  value: Value;
  options: { value: Value; label: string; disabled?: boolean }[];
  onChange: (value: Value) => void;
  label: string;
}) => (
  <ToggleGroup.Root
    type="single"
    className={css.segments}
    value={props.value}
    aria-label={props.label}
    onValueChange={value => value && props.onChange(value as Value)}
  >
    {props.options.map(option => (
      <ToggleGroup.Item key={option.value} value={option.value} disabled={option.disabled ?? false}>
        {option.label}
      </ToggleGroup.Item>
    ))}
  </ToggleGroup.Root>
);

export const Field = (props: {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  children: (id: string) => ReactNode;
}) => {
  const id = useId();
  return (
    <div className={css.field}>
      <label className={css.fieldLabel} htmlFor={id}>
        {props.label}
      </label>
      {props.children(id)}
      {props.error ? (
        <p className={css.invalid} role="alert">
          {props.error}
        </p>
      ) : (
        props.hint && <p className={css.hint}>{props.hint}</p>
      )}
    </div>
  );
};

export const ProgressBar = ({
  fraction,
  label,
}: {
  fraction: number | undefined;
  label: string;
}) => (
  <div
    className={css.track}
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    {...(fraction === undefined ? {} : { 'aria-valuenow': Math.round(fraction * 100) })}
  >
    {fraction === undefined ? (
      <div className={classes(css.bar, css.waiting)} />
    ) : (
      <div className={css.bar} style={{ transform: `scaleX(${fraction})` }} />
    )}
  </div>
);
