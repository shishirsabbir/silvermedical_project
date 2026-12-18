import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Check, ImagePlus, Star, Trash2, Upload } from 'lucide-react';
import { imageFormats, type MediaImageSize } from '@silver-medical/contracts/media-project';
import { ImageReview } from './image-review';
import type { PreparedImage } from './image-upload';

export interface StoredImage {
  id: string;
  filename: string;
  url: string;
  thumbUrl: string;
  kind: string;
  primary: boolean;
  withdrawn: boolean;
  width?: number;
  height?: number;
  sizes?: MediaImageSize[];
}

export interface EditorImage {
  key: string;
  filename: string;
  upload?: PreparedImage;
  stored?: StoredImage;
  removed?: boolean;
}

export function readBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read ' + file.name + '. Choose the file again.'));
    reader.readAsDataURL(file);
  });
}

function Photo({ image, large = false }: { image: EditorImage; large?: boolean }) {
  const [preview, setPreview] = useState('');
  const file = image.upload?.file;
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const src = image.stored ? (large ? image.stored.url : image.stored.thumbUrl) : preview;
  return src ? <img src={src} alt={large ? image.filename : ''} /> : null;
}

interface GalleryProps {
  images: EditorImage[];
  primary: string;
  fixture?: { src: string; filename: string; removed: boolean; onRemove?: (removed: boolean) => void };
  busy: boolean;
  destination?: string;
  focusImages?: boolean;
  onAdd: (images: EditorImage[]) => void;
  onPrimary: (key: string) => void;
  onRemove: (key: string) => void;
  onUndo: (key: string) => void;
}

export function EditorImages({
  images,
  primary,
  fixture,
  busy,
  destination,
  focusImages,
  onAdd,
  onPrimary,
  onRemove,
  onUndo,
}: GalleryProps) {
  const [dragging, setDragging] = useState(false);
  const [review, setReview] = useState<File[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const visible = images.filter((image) => !image.removed);
  const selected = visible.find((image) => image.key === primary) ?? visible[0];
  const removed = images.filter((image) => image.removed);

  useEffect(() => {
    if (focusImages) heading.current?.focus();
  }, [focusImages]);

  function add(files: FileList | null) {
    if (!busy && files?.length) setReview(Array.from(files));
  }

  function drop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    add(event.dataTransfer.files);
  }

  return (
    <section id="product-images" className="panel author-section image-section">
      <header className="author-section-heading">
        <ImagePlus size={19} aria-hidden="true" />
        <h2 ref={heading} tabIndex={-1}>
          Product images
        </h2>
      </header>
      {(selected || (fixture && !fixture.removed)) && (
        <figure className="author-image-preview">
          {selected ? (
            <Photo image={selected} large />
          ) : (
            <img src={fixture?.src} alt="Current catalogue image" />
          )}
          <figcaption>
            <Star size={12} fill="currentColor" aria-hidden="true" /> Main image
          </figcaption>
        </figure>
      )}
      <label
        className={'author-upload' + (dragging ? ' drag-over' : '')}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <input
          type="file"
          className="sr-only"
          aria-label="Choose images"
          multiple
          accept={imageFormats.join(',')}
          disabled={busy}
          onChange={(event) => {
            add(event.currentTarget.files);
            event.currentTarget.value = '';
          }}
        />
        <span className="author-upload-icon">
          <Upload size={22} aria-hidden="true" />
        </span>
        <span>
          <strong>Choose images</strong> or drag them here
        </span>
        <small>JPG, PNG or WebP · Up to 12 MiB per image</small>
      </label>
      {review.length > 0 && <ImageReview files={review} destination={destination ?? 'Product gallery'} confirmLabel="Add to gallery"
        confirm={upload => onAdd([{ key: upload.key, filename: upload.file.name, upload }])} close={() => setReview([])} />}
      {fixture && !selected && !fixture.removed && (
        <div className="author-image-row">
          <span className="author-image-thumbnail">
            <img src={fixture.src} alt="" />
          </span>
          <span className="author-image-info">
            <strong>{fixture.filename}</strong>
            <small>Current catalogue image</small>
          </span>
          {fixture.onRemove && (
            <button
              type="button"
              className="photo-action"
              aria-label={'Remove ' + fixture.filename}
              title="Remove image"
              onClick={() => fixture.onRemove?.(true)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {fixture?.removed && !selected && (
        <div className="author-undo">
          <span>{fixture.filename} will be removed.</span>
          <button type="button" onClick={() => fixture.onRemove?.(false)}>
            Undo
          </button>
        </div>
      )}
      {visible.length > 0 && (
        <ul className="author-image-list" aria-label="Product gallery">
          {visible.map((image) => (
            <li key={image.key} className="author-image-row">
              <span className="author-image-thumbnail">
                <Photo image={image} />
              </span>
              <span className="author-image-info">
                <strong>{image.filename}</strong>
                <small>
                  {image.key === selected?.key ? 'Main image' : 'Gallery image'}
                  {image.upload ? ' · Ready to upload' : ''}
                </small>
              </span>
              <div className="author-image-actions">
                {image.key !== selected?.key && (
                  <button
                    type="button"
                    className="photo-action"
                    aria-label={'Set ' + image.filename + ' as primary'}
                    title="Make main image"
                    onClick={() => onPrimary(image.key)}
                  >
                    <Star size={16} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="photo-action"
                  aria-label={'Remove ' + image.filename}
                  title="Remove image"
                  onClick={() => onRemove(image.key)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {removed.map((image) => (
        <div key={image.key} className="author-undo">
          <span>{image.filename} will be removed.</span>
          <button type="button" onClick={() => onUndo(image.key)}>
            Undo
          </button>
        </div>
      ))}
      {visible.some((image) => image.upload) && (
        <p className="author-image-hint">
          <Check size={14} aria-hidden="true" />
          {fixture
            ? 'Your images replace the current catalogue photo when you save.'
            : 'Images upload when you save the draft.'}
        </p>
      )}
    </section>
  );
}
