import { useEffect, useState } from 'react';
import { useText } from '../../lib/i18n';
import { openDialog } from '../../lib/store';
import css from './Create.module.css';

const carriesFiles = (event: DragEvent): boolean =>
  event.dataTransfer?.types.includes('Files') ?? false;

export const DropZone = () => {
  const t = useText();
  const [active, setActive] = useState(false);

  useEffect(() => {
    let depth = 0;
    const enter = (event: DragEvent): void => {
      if (carriesFiles(event) && ++depth === 1) setActive(true);
    };
    const leave = (event: DragEvent): void => {
      if (carriesFiles(event) && --depth <= 0) {
        depth = 0;
        setActive(false);
      }
    };
    const over = (event: DragEvent): void => event.preventDefault();
    const drop = (event: DragEvent): void => {
      event.preventDefault();
      depth = 0;
      setActive(false);
      const file = event.dataTransfer?.files[0];
      const path = file && window.worldstead.pathOf(file);
      if (path) openDialog({ kind: 'import', path });
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  if (!active) return null;
  return (
    <div className={css.overlay}>
      <b>{t('import.drop')}</b>
      <p>{t('import.dropHint')}</p>
    </div>
  );
};
