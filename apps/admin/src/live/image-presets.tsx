import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { Button, Input } from 'tilework-ui';
import { imageLimits, type ImageDimensions } from '@silver-medical/contracts/media-project';
import { catalogueCanvas } from './image-edits';

type CanvasPreset = ImageDimensions & { name: string };
const builtIn = [catalogueCanvas, { name: 'Portrait', width: 1000, height: 1250 },
  { name: 'Landscape', width: 1600, height: 1200 }, { name: 'Wide', width: 1920, height: 1080 }];
const storageKey = 'silvermedical.editor.canvas-presets.v1';

function validPreset(value: Partial<CanvasPreset> | null): value is CanvasPreset {
  const { name, width, height } = value ?? {};
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 48 &&
    typeof width === 'number' && Number.isInteger(width) && width >= 1 && width <= imageLimits.canvasEdge &&
    typeof height === 'number' && Number.isInteger(height) && height >= 1 && height <= imageLimits.canvasEdge &&
    width * height <= imageLimits.canvasPixels;
}

function readPresets(): CanvasPreset[] {
  const values = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  return Array.isArray(values) ? values.filter(validPreset) : [];
}

export function ImagePresets({ size, apply }: { size: ImageDimensions; apply: (preset: CanvasPreset) => void }) {
  const [custom, setCustom] = useState<CanvasPreset[]>(() => { try { return readPresets(); } catch { return []; } });
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  function persist(remove?: string) {
    try {
      const saved = readPresets();
      const label = name.trim();
      if (!remove && [...builtIn, ...saved].some(item => item.name.toLowerCase() === label.toLowerCase())) {
        setMessage('Choose a different preset name.'); return;
      }
      const next = remove ? saved.filter(item => item.name !== remove)
        : [...saved, { name: label, width: size.width, height: size.height }];
      localStorage.setItem(storageKey, JSON.stringify(next));
      setCustom(next);
      if (!remove) setName('');
      setMessage(remove ? 'Preset removed.' : 'Preset saved in this browser.');
    } catch { setMessage('Browser storage is unavailable.'); }
  }
  return <>
    <ul className="image-presets" aria-label="Canvas sizes">
      {[...builtIn, ...custom].map(item => {
        const active = size.width === item.width && size.height === item.height;
        return <li key={item.name}><button type="button" aria-pressed={active} onClick={() => apply(item)}>
          <i aria-hidden="true" style={{ aspectRatio: item.width / item.height }} />
          <span><strong>{item.name}</strong><small>{item.width} × {item.height} px</small></span>
          {active && <Check size={15} aria-hidden="true" />}
        </button>{custom.includes(item) && <Button type="button" variant="default" aria-label={'Remove ' + item.name}
          onClick={() => persist(item.name)}><Trash2 size={15} /></Button>}</li>;
      })}
    </ul>
    <div className="image-property-section">
      <Input label="Preset name" value={name} maxLength={48} onChange={event => setName(event.target.value)} />
      <Button type="button" variant="default" disabled={!name.trim()} onClick={() => persist()}>Save current size</Button>
    </div>
    {message && <p role="status">{message}</p>}
  </>;
}
