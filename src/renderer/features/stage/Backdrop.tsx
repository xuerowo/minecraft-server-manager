import { useEffect, useState } from 'react';
import { classes } from '../../ui/controls';
import css from './Stage.module.css';

const ARRIVAL_MS = 420;

export type Tone = 'awake' | 'asleep' | 'veiled';

interface Layer {
  url: string;
  tone: Tone;
  ready: boolean;
}

export const Backdrop = ({ url, tone }: { url: string; tone: Tone }) => {
  const [layers, setLayers] = useState<Layer[]>([{ url, tone, ready: url === '' }]);
  const top = layers.at(-1);

  if (top?.url !== url)
    setLayers([...layers.filter(layer => layer.ready).slice(-1), { url, tone, ready: url === '' }]);
  else if (top.tone !== tone) setLayers([...layers.slice(0, -1), { ...top, tone }]);

  const arrived = top?.ready === true && layers.length > 1;
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(() => setLayers(list => list.slice(-1)), ARRIVAL_MS);
    return () => clearTimeout(timer);
  }, [arrived]);

  const settle = (loaded: string): void =>
    setLayers(list =>
      list.map(layer => (layer.url === loaded ? { ...layer, ready: true } : layer)),
    );

  return layers.map(layer => (
    <div key={layer.url} className={classes(css.layer, layer.ready ? css.arrived : css.pending)}>
      {layer.url === '' ? (
        <div className={classes(css.fallback, layer.tone !== 'awake' && css.asleep)} />
      ) : (
        <img
          src={layer.url}
          alt=""
          draggable={false}
          className={classes(css.image, layer.tone !== 'awake' && css[layer.tone])}
          onLoad={() => settle(layer.url)}
          onError={() => settle(layer.url)}
        />
      )}
    </div>
  ));
};
