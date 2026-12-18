import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  ArrowDown, ArrowUp, Check, Crop, Download, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Focus, Hand, ImagePlus,
  History, Layers, Maximize, Minus, PanelsTopLeft, Plus, Redo2, RotateCw, ScanLine, Square, Trash2, Type, Undo2,
} from 'lucide-react';
import { Button, Checkbox, Input, Select } from 'tilework-ui';
import { createImageProject, fitImageSize, imageFormats, imageLimits, validateImageProject, type ImageLayer, type ImageProject } from '@silver-medical/contracts/media-project';
import { decodeImage, drawImageProject, renderImage, webpFilename, type ImageFormat, type ImageSources } from './image-canvas';
import { alignLayer, aspectFrame, aspectRatios, clamp, cropProject, fitProjectToCanvas, fullFrame, resizeProject, rotateProject, type Frame } from './image-edits';
import { ImagePresets } from './image-presets';
import brandMark from '../../../storefront/public/brand/silver-medical-mark.svg';
import './image-studio.css';

type Tab = 'crop' | 'resize' | 'layers' | 'history' | 'presets';
const panels = { crop: Crop, resize: Maximize, presets: PanelsTopLeft, layers: Layers, history: History };
const tabNames: Record<Tab, string> = { layers: 'Layers', crop: 'Crop', resize: 'Resize', history: 'History', presets: 'Presets' };
type Entry = { project: ImageProject; label: string; group?: string; time?: number };
type Point = { x: number; y: number };
type Gesture = { type: 'crop' | 'move' | 'pan' | 'shiftCrop'; start: Point; scroll?: Point; moved?: ImageLayer; frame?: Frame };

function PixelField({ label, value, min = 0, max = imageLimits.canvasEdge, change }: {
  label: string; value: number; min?: number; max?: number; change: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return <Input label={label} type="number" min={min} max={max} value={draft ?? Math.round(value)}
    onChange={event => setDraft(event.target.value)} onBlur={event => {
      if (draft?.trim() && Number.isFinite(event.currentTarget.valueAsNumber)) change(clamp(event.currentTarget.valueAsNumber, min, max));
      setDraft(undefined);
    }} onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
    }} />;
}

function Range({ label, value, max, change }: { label: string; value: number; max: number; change: (n: number) => void }) {
  return <label className="image-range"><span>{label}<output>{value}%</output></span>
    <input type="range" aria-label={label} min={0} max={max} value={value}
      style={{ '--range-progress': `${value / max * 100}%` } as CSSProperties}
      onChange={event => change(event.currentTarget.valueAsNumber)} />
  </label>;
}

export default function ImageStudio({ initial, sources, filename, back, submit, submitLabel, onEdit, children }: {
  initial: ImageProject;
  sources: ImageSources;
  filename: string;
  back: ReactNode;
  submitLabel: string;
  submit: (project: ImageProject) => Promise<void>;
  onEdit?: (project: ImageProject, sources: ImageSources) => void;
  children?: ReactNode;
}) {
  const [history, setHistory] = useState(() => ({ entries: [{ project: { ...initial, background: '#ffffff' }, label: 'Opened image' }] as Entry[], cursor: 0 }));
  const project = history.entries[history.cursor].project;
  const [selectedId, setSelectedId] = useState(initial.layers.at(-1)?.id);
  const layer = project.layers.find(item => item.id === selectedId) ?? project.layers.at(-1)!;
  const [tab, setTab] = useState<Tab>('crop');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(false);
  const [guides, setGuides] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [cropDraft, setCrop] = useState<Frame>();
  const [cropMode, setCropMode] = useState('custom');
  const [resizeDraft, setResize] = useState(project);
  const [lockRatio, setLockRatio] = useState(true);
  const [draggedLayer, setDraggedLayer] = useState<ImageLayer>();
  const [guidelines, setGuidelines] = useState<{ x?: number; y?: number }>({});
  const [format, setFormat] = useState<ImageFormat>('image/webp');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [stageSize, setStageSize] = useState({ width: 640, height: 480 });
  const stage = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const addImageInput = useRef<HTMLInputElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const live = useRef(false);
  const inFlight = useRef(false);

  const original = sources.get('original') || sources.values().next().value;
  const display = comparing && original
    ? createImageProject(original.bitmap.width, original.bitmap.height, sources.has('original') ? 'original' : sources.keys().next().value!, filename)
    : draggedLayer ? { ...project, layers: project.layers.map(item => item.id === draggedLayer.id ? draggedLayer : item) } : project;
  const scale = Math.max(.001, Math.min(stageSize.width / display.width, stageSize.height / display.height)) * zoom;
  const renderedWidth = display.width * scale;
  const renderedHeight = display.height * scale;
  const crop = cropDraft ?? fullFrame(project);
  const cropRatio = cropDraft && cropMode !== 'custom' ? Number(cropMode) : undefined;

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (canvas.current) drawImageProject(canvas.current, display, sources,
        Math.min(1850, Math.max(1, Math.ceil(Math.max(renderedWidth, renderedHeight) * window.devicePixelRatio))));
    });
    return () => cancelAnimationFrame(frame);
  }, [display, renderedWidth, renderedHeight, sources]);

  function updateHistory(next: ImageProject, label: string, group?: string) {
    try {
      const clean = validateImageProject(next);
      if (JSON.stringify(clean) === JSON.stringify(project)) return project;
      const time = Date.now();
      const previous = history.entries[history.cursor];
      const replace = Boolean(group && previous.group === group && time - (previous.time ?? 0) < 900);
      const entries = [...history.entries.slice(0, history.cursor + (replace ? 0 : 1)), { project: clean, label, group, time }].slice(-41);
      setHistory({ entries, cursor: entries.length - 1 });
      setComparing(false);
      setCrop(undefined);
      setResize(clean);
      setMessage('');
      onEdit?.(clean, sources);
      return clean;
    } catch (error) { setMessage((error as Error).message); }
  }

  function jump(cursor: number) {
    if (cursor < 0 || cursor >= history.entries.length || cursor === history.cursor) return;
    const next = history.entries[cursor].project;
    setHistory({ ...history, cursor });
    setCrop(undefined);
    setResize(next);
    setComparing(false);
    setMessage('');
    onEdit?.(next, sources);
  }

  function changeLayer(next: ImageLayer, label: string, continuous = false) {
    updateHistory({ ...project, layers: project.layers.map(item => item.id === next.id ? next : item) },
      label, continuous ? next.id + ':' + label : undefined);
  }

  function reorder(direction: -1 | 1) {
    const layers = [...project.layers];
    const from = layers.indexOf(layer), to = from + direction;
    if (to < 0 || to >= layers.length) return;
    [layers[from], layers[to]] = [layers[to], layers[from]];
    updateHistory({ ...project, layers }, direction === 1 ? 'Raised layer' : 'Lowered layer');
  }

  function addLayer(next: ImageLayer) {
    setSelectedId(next.id);
    setTab('layers');
    updateHistory({ ...project, layers: [...project.layers, next] }, 'Added ' + next.type + ' layer');
  }

  function geometry(width: number, height: number) {
    return { id: crypto.randomUUID(), x: Math.round((project.width - width) / 2), y: Math.round((project.height - height) / 2),
      width, height, rotation: 0, opacity: 100, flipX: false, flipY: false, hidden: false };
  }

  function addAnnotation(type: 'text' | 'shape') {
    const rect = geometry(Math.max(1, Math.round(project.width * .6)), Math.max(1, Math.round(project.height * .23)));
    addLayer(type === 'text'
      ? { ...rect, type, name: 'Text', text: 'Text', color: '#172a32', fontSize: clamp(Math.round(project.height * .08), 6, 2048) }
      : { ...rect, type, name: 'Shape', shape: 'rectangle', color: '#005c57' });
  }

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage('');
    setBusy(true);
    try { await action(); }
    catch (error) { if (live.current) setMessage((error as Error).message || 'The edit could not be completed.'); }
    finally {
      inFlight.current = false;
      if (live.current) setBusy(false);
    }
  }

  async function addImage(file: File) {
    await run(async () => {
      const usedPixels = [...sources.values()].reduce((sum, source) => sum + source.bitmap.width * source.bitmap.height, 0);
      const source = await decodeImage(file, imageLimits.projectPixels - usedPixels);
      if (!live.current) { source.bitmap.close(); return; }
      const id = crypto.randomUUID();
      sources.set(id, source);
      const fitted = fitImageSize(source.bitmap.width, source.bitmap.height, Math.max(1, Math.round(Math.min(project.width, project.height) * .8)));
      addLayer({ ...geometry(fitted.width, fitted.height), type: 'image', name: file.name.slice(0, 160), source: id,
        brightness: 100, saturation: 100, contrast: 100 });
    });
  }

  async function download() {
    await run(async () => {
      const blob = await renderImage(project, sources, format, imageLimits.canvasEdge);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = webpFilename(filename, '-edited').replace(/webp$/, format === 'image/jpeg' ? 'jpg' : format.slice(6));
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  function coordinates(event: PointerEvent): Point {
    const bounds = board.current!.getBoundingClientRect();
    return { x: clamp(Math.round((event.clientX - bounds.left) / scale), 0, project.width),
      y: clamp(Math.round((event.clientY - bounds.top) / scale), 0, project.height) };
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (busy || event.button !== 0) return;
    if (pan) {
      gesture.current = { type: 'pan', start: { x: event.clientX, y: event.clientY },
        scroll: { x: stage.current!.scrollLeft, y: stage.current!.scrollTop } };
    } else if (comparing) return;
    else if (tab === 'crop') {
      const target = event.target as HTMLElement;
      const corner = target.dataset.corner;
      if (corner) {
        gesture.current = { type: 'crop', start: {
          x: corner.endsWith('w') ? crop.x + crop.width : crop.x,
          y: corner.startsWith('n') ? crop.y + crop.height : crop.y,
        } };
      } else if (cropDraft && target.closest('.image-crop-mask')) {
        gesture.current = { type: 'shiftCrop', start: coordinates(event), frame: crop };
      } else gesture.current = { type: 'crop', start: coordinates(event) };
    }
    else if (tab === 'layers' && !layer.hidden) gesture.current = { type: 'move', start: { x: event.clientX, y: event.clientY } };
    else return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active) return;
    const { start } = active;
    if (active.type === 'pan' && active.scroll) {
      stage.current!.scrollTo(active.scroll.x + start.x - event.clientX, active.scroll.y + start.y - event.clientY);
    } else if (active.type === 'crop') {
      const end = coordinates(event);
      const dx = end.x - start.x, dy = end.y - start.y;
      let width = Math.max(1, Math.abs(dx)), height = Math.max(1, Math.abs(dy));
      if (cropRatio) {
        const maxWidth = dx < 0 ? start.x : project.width - start.x;
        const maxHeight = dy < 0 ? start.y : project.height - start.y;
        const extent = Math.min(Math.max(width, height * cropRatio), maxWidth, maxHeight * cropRatio);
        width = Math.max(1, Math.round(extent));
        height = Math.max(1, Math.round(extent / cropRatio));
      } else setCropMode('custom');
      setCrop({ x: clamp(dx < 0 ? start.x - width : start.x, 0, project.width - width),
        y: clamp(dy < 0 ? start.y - height : start.y, 0, project.height - height), width, height });
    } else if (active.type === 'shiftCrop' && active.frame) {
      const point = coordinates(event), frame = active.frame;
      setCrop({ ...frame, x: clamp(frame.x + point.x - start.x, 0, project.width - frame.width),
        y: clamp(frame.y + point.y - start.y, 0, project.height - frame.height) });
    } else if (active.type === 'move') {
      const next = { ...layer, x: Math.round(layer.x + (event.clientX - start.x) / scale), y: Math.round(layer.y + (event.clientY - start.y) / scale) };
      const aligned = guides && !event.altKey ? alignLayer(project, next, 6 / scale) : { layer: next, x: undefined, y: undefined };
      active.moved = aligned.layer;
      setGuidelines({ x: aligned.x, y: aligned.y });
      setDraggedLayer(aligned.layer);
    }
  }

  function end(cancel = false) {
    const moved = gesture.current?.moved;
    gesture.current = null;
    setDraggedLayer(undefined);
    setGuidelines({});
    if (moved && !cancel) changeLayer(moved, 'Moved layer');
  }

  function shortcut(event: KeyboardEvent<HTMLElement>) {
    if (busy || (event.target as HTMLElement).matches('input, textarea, select, [contenteditable]')) return;
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      jump(history.cursor + (event.shiftKey || event.key.toLowerCase() === 'y' ? 1 : -1));
    }
    if (event.target === board.current && tab === 'layers' && !comparing && !layer.hidden) {
      const deltas: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
      const step = deltas[event.key];
      if (!step) return;
      event.preventDefault();
      const distance = event.shiftKey ? 10 : 1;
      changeLayer({ ...layer, x: layer.x + step.x * distance, y: layer.y + step.y * distance }, 'Moved layer', true);
    }
  }

  function changeCrop(property: keyof Frame, n: number) {
    const next = { ...crop, [property]: Math.round(n) };
    if (!cropDraft) setCropMode('custom');
    if (cropRatio && (property === 'width' || property === 'height')) {
      const extent = Math.min(property === 'width' ? n : n * cropRatio,
        project.width - next.x, (project.height - next.y) * cropRatio);
      next.width = Math.max(1, Math.round(extent));
      next.height = Math.max(1, Math.round(extent / cropRatio));
    }
    next.x = clamp(next.x, 0, project.width - next.width);
    next.y = clamp(next.y, 0, project.height - next.height);
    next.width = clamp(next.width, 1, project.width - next.x);
    next.height = clamp(next.height, 1, project.height - next.y);
    setCrop(next);
  }

  function changeSize(dimension: 'width' | 'height', size: number) {
    const next = { ...resizeDraft, [dimension]: Math.round(size) };
    if (lockRatio) {
      const otherDimension = dimension === 'width' ? 'height' : 'width';
      next[otherDimension] = Math.max(1, Math.round(size * project[otherDimension] / project[dimension]));
    }
    setResize(next);
  }

  const editingLayer = draggedLayer ?? layer;
  const positions = { left: crop.x * scale, top: crop.y * scale, width: crop.width * scale, height: crop.height * scale };
  const layerBox = { left: editingLayer.x * scale, top: editingLayer.y * scale, width: editingLayer.width * scale,
    height: editingLayer.height * scale, transform: `rotate(${editingLayer.rotation}deg)` };
  const moreLayers = project.layers.length < imageLimits.layers;
  const removable = project.layers.length > 1 && project.layers.some(item => item.id !== layer.id && !item.hidden) &&
    (layer.type !== 'image' || project.layers.some(item => item.id !== layer.id && item.type === 'image'));
  const canHide = layer.hidden || project.layers.some(item => item.id !== layer.id && !item.hidden);
  function applyPending() {
    if (tab === 'crop' && cropDraft && (crop.width !== project.width || crop.height !== project.height))
      return updateHistory(cropProject(project, crop), 'Cropped canvas');
    if (tab === 'resize' && (resizeDraft.width !== project.width || resizeDraft.height !== project.height))
      return updateHistory(resizeProject(project, resizeDraft), 'Resized canvas');
    return project;
  }
  function rotateCanvas() {
    const next = tab === 'crop' && cropDraft ? cropProject(project, crop)
      : tab === 'resize' ? resizeProject(project, resizeDraft) : project;
    updateHistory(rotateProject(next), 'Rotated canvas');
  }
  const frameAtFullSize = aspectFrame(project, cropRatio ?? crop.width / crop.height);
  function scaleCrop(percent: number) {
    if (!cropDraft) setCropMode('custom');
    const width = Math.max(1, Math.round(frameAtFullSize.width * percent / 100));
    const height = Math.max(1, Math.round(frameAtFullSize.height * percent / 100));
    setCrop({ width, height, x: clamp(Math.round(crop.x + (crop.width - width) / 2), 0, project.width - width),
      y: clamp(Math.round(crop.y + (crop.height - height) / 2), 0, project.height - height) });
  }

  return <section className="image-studio" aria-label="Image editor" onKeyDown={shortcut}>
    <header className="image-studio-header">
      <div className="image-studio-brand"><img src={brandMark} alt="" /><span>Work<strong>Space</strong></span></div>
      <div className="image-studio-file"><strong>Image editor</strong><small title={filename}>{filename}</small></div>
      {back}
      <Button type="button" variant="primary" disabled={busy} onClick={() => {
        const next = applyPending();
        if (next) void run(() => submit(next));
      }}>
        <Check size={16} aria-hidden="true" /> {busy ? 'Working…' : submitLabel}
      </Button>
    </header>
    {children}
    {message && <div className="image-studio-error" role="alert">{message}</div>}
    <div className="image-studio-body">
      <div className="image-tool-rail" role="group" aria-label="Editor panels">
        {(['crop', 'rotate', 'resize', 'presets', 'layers', 'history'] as const).map(item => {
          if (item === 'rotate') return <button key={item} type="button" disabled={busy} onClick={rotateCanvas}
            title="Rotate canvas 90° clockwise"><RotateCw size={19} aria-hidden="true" />Rotate</button>;
          const Icon = panels[item];
          return <button type="button" key={item} aria-pressed={tab === item} disabled={busy}
            onClick={() => { if (item !== tab && !applyPending()) return; setTab(item); setPan(false); setComparing(false); }}>
            <Icon size={19} aria-hidden="true" />{tabNames[item]}</button>;
        })}
        <div className="image-rail-history" role="group" aria-label="Edit history controls">
          <Button type="button" variant="default" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={busy || history.cursor === 0} onClick={() => jump(history.cursor - 1)}><Undo2 size={17} /></Button>
          <Button type="button" variant="default" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={busy || history.cursor === history.entries.length - 1} onClick={() => jump(history.cursor + 1)}><Redo2 size={17} /></Button>
        </div>
      </div>
      <div className="image-viewport">
        <div ref={stage} className="image-stage" aria-label="Canvas viewport">
          <div ref={board} className="image-board" data-tool={pan ? 'pan' : comparing ? undefined : tab}
            style={{ width: renderedWidth, height: renderedHeight }} tabIndex={0} aria-label="Image canvas"
            onPointerDown={begin} onPointerMove={move} onPointerUp={() => end()} onPointerCancel={() => end(true)}>
            <canvas ref={canvas} role="img" aria-label={'Preview of ' + filename} />
            {tab === 'crop' && !comparing && <div className="image-crop-mask" data-movable={Boolean(cropDraft)} aria-hidden="true" style={positions}>
              {['nw', 'ne', 'sw', 'se'].map(corner => <span data-corner={corner} key={corner} />)}</div>}
            {tab === 'layers' && !comparing && !editingLayer.hidden && <div className="image-layer-outline" aria-hidden="true" style={layerBox} />}
            {guidelines.x !== undefined && <i className="image-guide image-guide-x" style={{ left: guidelines.x * scale }} />}
            {guidelines.y !== undefined && <i className="image-guide image-guide-y" style={{ top: guidelines.y * scale }} />}
          </div>
        </div>
        <div className="image-view-status">
          <span role="status">{comparing ? 'Original' : 'Canvas'} · {display.width} × {display.height} px</span>
          <div role="group" aria-label="Canvas view">
          <Button type="button" variant="default" title="Pan canvas" aria-label="Pan canvas" aria-pressed={pan} onClick={() => setPan(!pan)}><Hand size={16} /></Button>
          <Button type="button" variant="default" aria-pressed={comparing} disabled={!original || busy} onClick={() => setComparing(!comparing)}>Original</Button>
          </div>
          <div role="group" aria-label="Zoom">
            <Button type="button" variant="default" aria-label="Zoom out" disabled={zoom <= .25} onClick={() => setZoom(clamp(zoom / 1.25, .25, 8))}><Minus size={15} /></Button>
            <output aria-label="Zoom level">{Math.round(scale * 100)}%</output>
            <Button type="button" variant="default" aria-label="Zoom in" disabled={zoom >= 8} onClick={() => setZoom(clamp(zoom * 1.25, .25, 8))}><Plus size={15} /></Button>
            <Button type="button" variant="default" title="Fit to window" onClick={() => setZoom(1)}><Focus size={15} aria-hidden="true" /> Fit</Button>
          </div>
        </div>
      </div>
      <aside className="image-inspector" aria-label="Image properties">
        <h2 className="image-panel-title">{tabNames[tab]}</h2>
        <fieldset className="image-inspector-content" disabled={busy}>
          {tab === 'presets' && <ImagePresets size={project} apply={preset =>
            updateHistory(fitProjectToCanvas(project, preset), 'Applied preset · ' + preset.name)} />}
          {tab === 'crop' && <>
            <Select label="Aspect ratio" aria-label="Aspect ratio" value={cropDraft ? cropMode : 'full'} onChange={event => {
              const mode = event.target.value;
              setCropMode(mode);
              setCrop(mode === 'full' ? undefined : mode === 'custom' ? crop : aspectFrame(project, Number(mode)));
            }}>
              <option value="custom">Custom crop</option><option value="full">Full canvas</option>
              {aspectRatios.map(ratio => <option value={ratio.value} key={ratio.label}>{ratio.label}</option>)}
            </Select>
            <Range label="Crop size" max={100} value={Math.round(100 * crop.width / frameAtFullSize.width)} change={scaleCrop} />
            <details className="image-precise-crop"><summary>Exact position and size</summary><div className="image-paired-fields">
              <PixelField label="Left (px)" value={crop.x} max={project.width - 1} change={n => changeCrop('x', n)} />
              <PixelField label="Top (px)" value={crop.y} max={project.height - 1} change={n => changeCrop('y', n)} />
              <PixelField label="Width (px)" value={crop.width} min={1} max={project.width - crop.x} change={n => changeCrop('width', n)} />
              <PixelField label="Height (px)" value={crop.height} min={1} max={project.height - crop.y} change={n => changeCrop('height', n)} />
            </div></details>
            <div className="image-control-row">
              <Button type="button" variant="default" onClick={() => setCrop(undefined)}>Reset</Button>
              <Button type="button" variant="primary" onClick={() => updateHistory(cropProject(project, crop), 'Cropped canvas')}><Crop size={15} /> Apply crop</Button>
            </div>
          </>}
          {tab === 'resize' && <>
            <div className="image-paired-fields">
              <PixelField label="Width (px)" min={1} value={resizeDraft.width} change={n => changeSize('width', n)} />
              <PixelField label="Height (px)" min={1} value={resizeDraft.height} change={n => changeSize('height', n)} />
            </div>
            <Checkbox label="Keep proportions" checked={lockRatio} onChange={event => setLockRatio(event.currentTarget.checked)} />
            <div className="image-control-row">
              <Button type="button" variant="default" onClick={() => setResize(project)}>Reset</Button>
              <Button type="button" variant="primary" onClick={() => updateHistory(resizeProject(project, resizeDraft), 'Resized canvas')}>
                <Maximize size={15} /> Apply resize
              </Button>
            </div>
          </>}
          {tab === 'history' && <ol className="image-history">
            {history.entries.map((entry, i) => <li key={i}><button type="button" aria-current={i === history.cursor ? 'step' : undefined}
              className={i > history.cursor ? 'future' : undefined} onClick={() => jump(i)}>{entry.label}{i === history.cursor && <Check size={15} />}</button></li>)}
          </ol>}
          {tab === 'layers' && <>
            <div className="image-control-row" role="group" aria-label="Add a layer">
              <Button type="button" variant="default" title="Add image layer" aria-label="Add image layer" disabled={!moreLayers || sources.size >= imageLimits.sources} onClick={() => addImageInput.current?.click()}><ImagePlus size={16} /></Button>
              <Button type="button" variant="default" title="Add text layer" aria-label="Add text layer" disabled={!moreLayers} onClick={() => addAnnotation('text')}><Type size={16} /></Button>
              <Button type="button" variant="default" title="Add shape layer" aria-label="Add shape layer" disabled={!moreLayers} onClick={() => addAnnotation('shape')}><Square size={16} /></Button>
              <input type="file" hidden ref={addImageInput} accept={imageFormats.join(',')} onChange={event => {
                const file = event.target.files?.[0];
                event.currentTarget.value = '';
                if (file) void addImage(file);
              }} />
            </div>
            <ul className="image-layer-list" aria-label="Layer order">
              {[...project.layers].reverse().map(item => <li key={item.id}><button type="button" aria-pressed={item.id === layer.id}
                onClick={() => { setSelectedId(item.id); setComparing(false); }} title={item.name}>
                <Layers size={15} aria-hidden="true" /><span>{item.name || 'Layer'}</span>{item.hidden && <EyeOff size={14} aria-label="Hidden" />}
              </button></li>)}
            </ul>
            <div className="image-control-row" role="group" aria-label="Selected layer actions">
              <Button type="button" variant="default" title="Raise layer" aria-label="Raise layer" disabled={project.layers.at(-1)?.id === layer.id} onClick={() => reorder(1)}><ArrowUp size={15} /></Button>
              <Button type="button" variant="default" title="Lower layer" aria-label="Lower layer" disabled={project.layers[0].id === layer.id} onClick={() => reorder(-1)}><ArrowDown size={15} /></Button>
              <Button type="button" variant="default" title={layer.hidden ? 'Show layer' : 'Hide layer'} aria-label={layer.hidden ? 'Show layer' : 'Hide layer'}
                disabled={!canHide} onClick={() => changeLayer({ ...layer, hidden: !layer.hidden }, layer.hidden ? 'Showed layer' : 'Hid layer')}>{layer.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</Button>
              <Button type="button" variant="default" title="Delete layer" aria-label="Delete layer" disabled={!removable}
                onClick={() => updateHistory({ ...project, layers: project.layers.filter(item => item.id !== layer.id) }, 'Deleted layer')}><Trash2 size={15} /></Button>
            </div>
          <Button type="button" variant="default" title="Snap to edges and centres" aria-pressed={guides} onClick={() => setGuides(!guides)}><ScanLine size={17} aria-hidden="true" /> Guides</Button>
            <div className="image-property-section" key={layer.id}>
              <Input label="Layer name" value={layer.name} maxLength={160} onChange={event => changeLayer({ ...layer, name: event.target.value }, 'Renamed layer', true)} />
              <div className="image-paired-fields">
                <PixelField label="Left (px)" value={layer.x} min={-32768} max={32768} change={x => changeLayer({ ...layer, x }, 'Moved layer')} />
                <PixelField label="Top (px)" value={layer.y} min={-32768} max={32768} change={y => changeLayer({ ...layer, y }, 'Moved layer')} />
                <PixelField label="Width (px)" value={layer.width} min={1} max={32768} change={width => changeLayer({ ...layer, width }, 'Scaled layer')} />
                <PixelField label="Height (px)" value={layer.height} min={1} max={32768} change={height => changeLayer({ ...layer, height }, 'Scaled layer')} />
              </div>
              <div className="image-layer-transform">
                <PixelField label="Rotation (°)" value={layer.rotation} min={-360} max={360} change={rotation => changeLayer({ ...layer, rotation }, 'Rotated layer')} />
                <Button type="button" variant="default" title="Flip horizontally" aria-label="Flip horizontally" aria-pressed={layer.flipX}
                  onClick={() => changeLayer({ ...layer, flipX: !layer.flipX }, 'Flipped horizontally')}><FlipHorizontal2 size={16} /></Button>
                <Button type="button" variant="default" title="Flip vertically" aria-label="Flip vertically" aria-pressed={layer.flipY}
                  onClick={() => changeLayer({ ...layer, flipY: !layer.flipY }, 'Flipped vertically')}><FlipVertical2 size={16} /></Button>
              </div>
              <Range label="Opacity" max={100} value={layer.opacity} change={opacity => changeLayer({ ...layer, opacity }, 'Adjusted opacity', true)} />
              {layer.type === 'image' && <div className="image-adjustments">
                {(['brightness', 'contrast', 'saturation'] as const).map(key => <Range label={key[0].toUpperCase() + key.slice(1)}
                  key={key} max={200} value={layer[key]} change={value => changeLayer({ ...layer, [key]: value }, 'Adjusted ' + key, true)} />)}
                <Button type="button" variant="default" onClick={() => changeLayer({ ...layer, brightness: 100, contrast: 100, saturation: 100 }, 'Reset colour adjustments')}>Reset colour</Button>
              </div>}
              {layer.type === 'text' && <>
                <label className="image-text-field">Text <textarea value={layer.text} maxLength={2000}
                  onChange={event => changeLayer({ ...layer, text: event.target.value }, 'Edited text', true)} /></label>
                <PixelField label="Font size (px)" min={6} max={2048} value={layer.fontSize} change={fontSize => changeLayer({ ...layer, fontSize }, 'Adjusted font size')} />
              </>}
              {layer.type === 'shape' && <Select label="Shape" aria-label="Shape" value={layer.shape} onChange={event => changeLayer({ ...layer, shape: event.target.value as 'rectangle' | 'ellipse' }, 'Changed shape')}>
                <option value="rectangle">Rectangle</option><option value="ellipse">Ellipse</option>
              </Select>}
              {layer.type !== 'image' && <label className="image-colour-setting">Colour <input type="color" value={layer.color}
                onChange={event => changeLayer({ ...layer, color: event.target.value }, 'Changed layer colour', true)} /></label>}
            </div>
          </>}
        </fieldset>
        <div className="image-export">
          <Select aria-label="Export format" value={format} onChange={event => setFormat(event.target.value as ImageFormat)}>
            <option value="image/webp">WebP</option><option value="image/png">PNG</option><option value="image/jpeg">JPEG</option>
          </Select>
          <Button type="button" variant="default" disabled={busy} onClick={() => void download()}><Download size={16} aria-hidden="true" /> Download</Button>
        </div>
      </aside>
    </div>
  </section>;
}
