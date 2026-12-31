import { useState } from 'react';
import { faceUrl, isAccountId } from '@shared/ipc';
import css from './Face.module.css';

const tint = (name: string): string => {
  const hash = [...name].reduce((sum, letter) => (sum * 137 + letter.charCodeAt(0) * 53) % 360, 7);
  return `oklch(0.8 0.085 ${hash})`;
};

const Portrait = ({ uuid }: { uuid: string }) => {
  const [failed, setFailed] = useState(false);
  return failed ? null : (
    <img src={faceUrl(uuid)} alt="" draggable={false} onError={() => setFailed(true)} />
  );
};

export const Face = ({ uuid, name, size }: { uuid: string; name: string; size: number }) => (
  <span
    className={css.face}
    style={{ ['--tint' as string]: tint(name), ['--size' as string]: `${size}px` }}
    aria-hidden
  >
    {name.slice(0, 1).toUpperCase()}
    {isAccountId(uuid) && <Portrait key={uuid} uuid={uuid} />}
  </span>
);
