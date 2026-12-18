import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ImageStudioPage } from './image-studio-page';
import { ArrowLeft, Check, Pencil } from 'lucide-react';
import { Button, Dialog, Select } from 'tilework-ui';
import { createImageProject, imageLimits, type ImageProject } from '@silver-medical/contracts/media-project';
import { closeSources, drawImageProject, loadSources, prepareEditedImage, webpFilename, type ImageSources } from './image-canvas';
import { aspectFrame, aspectRatios, catalogueCanvas, cropProject, fitProjectToCanvas } from './image-edits';
import type { PreparedImage } from './image-upload';
import './image-studio.css';

const ImageStudio = lazy(() => import('./image-studio'));

interface ReviewProps {
  files: File[];
  destination?: string;
  confirmLabel: string;
  confirm: (image: PreparedImage) => Promise<void> | void;
  close: () => void;
}

export function ImageReview({ files, ...props }: ReviewProps) {
  const [index, setIndex] = useState(0);
  function advance() {
    if (index + 1 < files.length) setIndex(index + 1);
    else props.close();
  }
  return <ReviewImage key={index} {...props} file={files[index]} next={advance} position={index + 1} total={files.length} />;
}

function ReviewImage({ file, next, close, confirm, confirmLabel, destination, position, total }: Omit<ReviewProps, 'files'> & {
  file: File; next: () => void; position: number; total: number;
}) {
  const [sources, setSources] = useState<ImageSources>();
  const [edited, setEdited] = useState<ImageProject>();
  const [ratio, setRatio] = useState('');
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const prepared = useRef<PreparedImage>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let loaded: ImageSources | undefined;
    loadSources(new Map([['original', file]]), controller.signal).then(result => {
      loaded = result;
      if (controller.signal.aborted) closeSources(result);
      else setSources(result);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => { controller.abort(); if (loaded) closeSources(loaded); };
  }, [file]);

  const original = sources?.get('original')?.bitmap;
  const review = useMemo(() => {
    if (!original) return;
    const project = edited ?? { ...createImageProject(original.width, original.height, 'original', 'Original image'), background: '#ffffff' };
    return ratio ? cropProject(project, aspectFrame(project, Number(ratio))) : project;
  }, [original, edited, ratio]);

  useEffect(() => {
    if (!editing && canvas.current && review && sources) drawImageProject(canvas.current, review, sources, imageLimits.masterEdge, 'product');
  }, [editing, review, sources]);

  async function accept() {
    if (lock.current || !review || !sources) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      prepared.current ??= await prepareEditedImage(review, sources, webpFilename(file.name));
      await confirm(prepared.current);
      next();
    } catch (error) {
      setMessage((error as Error).message || 'The image could not be added.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const returnToReview = () => setEditing(false);

  if (editing && review && sources) {
    const back = <Button type="button" variant="default" onClick={returnToReview}><ArrowLeft size={16} aria-hidden="true" /> Review</Button>;
    return <ImageStudioPage onExit={returnToReview}>
      <Suspense fallback={<div className="image-studio-header">{back}<p role="status">Opening editor…</p></div>}>
        <ImageStudio initial={edited || ratio ? review : fitProjectToCanvas(review, catalogueCanvas)} sources={sources} filename={file.name} submitLabel="Done" back={back}
          submit={async project => {
            setEdited(project);
            setRatio('');
            prepared.current = undefined;
            setMessage('');
            returnToReview();
          }} />
      </Suspense>
    </ImageStudioPage>;
  }

  return <Dialog open className="image-review-dialog"
    title={total > 1 ? `Review image ${position} of ${total}` : 'Review image'} description={destination}
    initialFocusRef={editButton} onOpenChange={open => { if (!open && !lock.current) close(); }}>
    <div className="image-review">
      {review && original ? <>
        <div className="image-review-preview"><canvas ref={canvas} role="img" aria-label={'Preview of ' + file.name} /></div>
        <div className="image-review-info">
          <strong title={file.name}>{file.name}</strong>
          <dl>
            <div><dt>Original</dt><dd>{original.width} × {original.height} px · {Math.ceil(file.size / 1024)} KB</dd></div>
            <div><dt>Upload size</dt><dd>{imageLimits.masterEdge} × {imageLimits.masterEdge} px · WebP</dd></div>
          </dl>
          <Select label="Crop preset" aria-label="Crop preset" value={ratio} disabled={busy} onChange={event => {
            setRatio(event.target.value);
            prepared.current = undefined;
          }}>
            <option value="">{edited ? 'Current edit' : 'Original framing'}</option>
            {aspectRatios.map(preset => <option key={preset.label} value={preset.value}>{preset.label}</option>)}
          </Select>
          <Button ref={editButton} type="button" variant="default" disabled={busy} onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" /> Edit image</Button>
        </div>
      </> : <p className="image-review-status" role="status">{message ? file.name : 'Reading ' + file.name + '…'}</p>}
      {message && <p role="alert" className="image-studio-error">{message}</p>}
      <footer className="image-review-actions">
        <Button type="button" variant="default" disabled={busy} onClick={close}>{total > 1 ? 'Cancel batch' : 'Cancel'}</Button>
        <div>
          {total > 1 && <Button type="button" variant="default" disabled={busy} onClick={next}>Skip image</Button>}
          <Button type="button" variant="primary" disabled={busy || !review} onClick={() => void accept()}>
            <Check size={16} aria-hidden="true" /> {busy ? 'Working…' : message && review ? 'Retry image' : confirmLabel}
          </Button>
        </div>
      </footer>
    </div>
  </Dialog>;
}
