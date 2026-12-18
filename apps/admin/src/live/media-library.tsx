import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, FileText, Folder, Grid2X2, ImageOff, Images, List, Upload } from 'lucide-react';
import { Button } from 'tilework-ui';
import { imageFormats, mediaSrcSet, type MediaImageSize } from '@silver-medical/contracts/media-project';
import { saveIntent, useResource } from './api';
import { Editor, Field, LoadState, SearchBox, SelectField, TaskForm } from './kit';
import { ProductUploadPicker } from './product-images';
import { readBase64 } from './editor-images';
import { ImageReview } from './image-review';
import { uploadImage } from './image-upload';
import { editProductHref } from './product-routes';
import './media-library.css';

export interface LibraryAsset {
  id: string;
  sku: string;
  productName?: string;
  kind: 'image' | 'document' | 'evidence';
  filename: string;
  bytes: number;
  url: string;
  thumbUrl: string | null;
  primary: boolean;
  withdrawn: boolean;
  productVersion: number;
  nextImageFilename?: string;
  width?: number;
  height?: number;
  sizes?: MediaImageSize[];
}

const foldersHref = '#media/folders';
export const mediaFolderHref = (sku: string) => foldersHref + '/' + encodeURIComponent(sku);

function Thumbnail({ file, list }: { file: LibraryAsset; list: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const src = attempt === 0 ? file.thumbUrl : attempt === 1 ? file.url : null;
  const smallest = file.sizes?.[0];
  return <div className="media-thumb">
    {src && file.kind === 'image'
      ? <img src={src} srcSet={attempt === 0 ? mediaSrcSet(file.sizes) : undefined} sizes={list ? '54px' : '(max-width: 480px) 44vw, 230px'}
          alt="" width={smallest?.width ?? 200} height={smallest?.height ?? 200} loading="lazy" decoding="async"
          onError={() => setAttempt(attempt + 1)} />
      : file.kind === 'image' ? <ImageOff size={24} aria-hidden="true" /> : <FileText size={24} aria-hidden="true" />}
  </div>;
}

function FileBrowser({ sku }: { sku?: string }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState(sku ? 'all' : 'image');
  const [sort, setSort] = useState('newest');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [history, setHistory] = useState<string[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setFilter(query.trim()); setHistory([]); }, 225);
    return () => window.clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({ kind, sort, q: filter, limit: '32' });
  if (sku) params.set('sku', sku);
  const cursor = history.at(-1);
  if (cursor) params.set('cursor', cursor);
  const { data, error, reload } = useResource<{ items: LibraryAsset[]; nextCursor: string | null }>(
    '/admin/media/library?' + params, true,
  );
  return <section className="media-browser" aria-label={sku ? 'Product folder files' : 'Catalogue files'}>
      <div className="media-browser-bar">
        <SearchBox label="Search media" placeholder={sku ? 'Search filenames' : 'Search filename, product or SKU'}
          value={query} onChange={value => setQuery(value)} />
        <SelectField label="File type" value={kind} onChange={(event) => { setKind(event.target.value); setHistory([]); }}>
          <option value="image">Images</option><option value="all">All files</option>
          <option value="document">Product documents</option><option value="evidence">Private evidence</option>
        </SelectField>
        <SelectField label="Sort" value={sort} onChange={event => { setSort(event.target.value); setHistory([]); }}>
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        </SelectField>
        <div className="media-view-controls" aria-label="File layout" role="group">
          <Button variant="default" aria-label="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><Grid2X2 size={17} aria-hidden="true" /></Button>
          <Button variant="default" aria-label="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={17} aria-hidden="true" /></Button>
        </div>
      </div>
      {data && error && <LoadState error={error} retry={reload} stale />}
      {!data ? <LoadState error={error} retry={reload} /> : <>
        {data.items.length ? <ul className={'media-items media-items--' + layout}>
          {data.items.map(file => <li key={file.id}>
            <a className="media-file" href={file.kind === 'image' ? '#media/edit/' + encodeURIComponent(file.id) + (sku ? '/folder' : '') : file.url}
              aria-label={(file.kind === 'image' ? 'Edit ' : 'Open ') + file.filename + ' for ' + file.sku}
              target={file.kind === 'image' ? undefined : '_blank'} rel={file.kind === 'image' ? undefined : 'noreferrer'}>
              <Thumbnail file={file} list={layout === 'list'} />
              <div className="media-file-text">
                <strong title={file.filename}>{file.filename}</strong>
                <span title={file.productName}>{file.productName || file.sku}</span>
                <small>{Math.ceil(file.bytes / 1024)} KB{file.width && file.height ? ` · ${file.width} × ${file.height} px` : ''}
                  {file.primary ? ' · Main image' : ''}{file.kind === 'evidence' ? ' · Private' : ''}</small>
              </div>
            </a>
            <a className="media-file-sku" href={editProductHref(file.sku, true)}>{file.sku}</a>
          </li>)}
        </ul> : <p className="media-empty">No matching files.</p>}
        {(history.length > 0 || data.nextCursor) && <div className="media-pagination">
          <Button variant="default" disabled={!history.length} onClick={() => setHistory(stack => stack.slice(0, -1))}>
            <ArrowLeft size={16} aria-hidden="true" /> Previous
          </Button>
          <span aria-live="polite">Page {history.length + 1}</span>
          <Button variant="default" disabled={!data.nextCursor} onClick={() => { if (data.nextCursor) setHistory(stack => [...stack, data.nextCursor!]); }}>
            Next <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </div>}
      </>}
    </section>;
}

function FolderBrowser() {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const size = 24;
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(0); }, 225);
    return () => window.clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({ q: search, limit: String(size), offset: String(page * size) });
  const source = useResource<{ items: { sku: string; name: string; fileCount: number }[]; hasMore: boolean }>(
    '/admin/media/folders?' + params,
  );
  return <section aria-label="Product folders">
    <div className="media-folder-search">
      <SearchBox label="Search product folders" placeholder="Search product name or SKU" value={query} onChange={setQuery} />
    </div>
    {!source.data ? <LoadState error={source.error} retry={source.reload} /> : <>
      {source.data.items.length ? <ul className="media-folder-grid">
        {source.data.items.map(folder => <li key={folder.sku}>
          <a href={mediaFolderHref(folder.sku)} className="media-folder-card">
            <span className="media-folder-icon"><Folder size={21} aria-hidden="true" /></span>
            <span className="media-folder-name"><strong>{folder.name}</strong>
              <small><code>{folder.sku}</code> · {folder.fileCount} {folder.fileCount === 1 ? 'file' : 'files'}</small>
            </span>
            <ChevronRight size={17} aria-hidden="true" />
          </a>
        </li>)}
      </ul> : <p className="media-empty">No matching product folders.</p>}
      {(page > 0 || source.data.hasMore) && <div className="media-pagination">
        <Button variant="default" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
        <span role="status">Page {page + 1}</span>
        <Button variant="default" disabled={!source.data.hasMore} onClick={() => setPage(page + 1)}>Next</Button>
      </div>}
    </>}
  </section>;
}

function FolderUpload({ sku, name, close, uploaded }: { sku: string; name: string; close: () => void; uploaded: (filename?: string) => void }) {
  const [kind, setKind] = useState('image');
  const [review, setReview] = useState<File[]>([]);
  const destination = name + ' · ' + sku;
  if (review.length) return <ImageReview files={review} destination={destination} confirmLabel="Upload image" close={close}
    confirm={async image => { const stored = await uploadImage(sku, image); uploaded(stored.filename); }} />;
  return <Editor title="Upload to this folder" description={destination} close={close}>
    <SelectField label="File type" value={kind} onChange={event => setKind(event.target.value)}>
      <option value="image">Product image</option><option value="document">Product document</option><option value="evidence">Private evidence</option>
    </SelectField>
    {kind === 'image' ? <label className="author-upload" onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      if (event.dataTransfer.files.length) setReview(Array.from(event.dataTransfer.files));
    }}>
      <input type="file" className="sr-only" multiple aria-label="Choose images" accept={imageFormats.join(',')}
        onChange={event => { if (event.currentTarget.files?.length) setReview(Array.from(event.currentTarget.files)); }} />
      <span className="author-upload-icon"><Upload size={21} aria-hidden="true" /></span>
      <span><strong>Choose images</strong> or drag them here</span>
      <small>JPG, PNG or WebP · Up to 12 MiB per image</small>
    </label> : <TaskForm key={kind} submit="Upload file" action={async form => {
      const file = form.get('file');
      if (!(file instanceof File) || !file.size) throw new Error('Choose a file.');
      if (file.size > 4 * 1024 * 1024) throw new Error('Select a file of 4 MiB or less.');
      await saveIntent('/admin/media', { sku, kind, filename: file.name, data: await readBase64(file) });
      uploaded();
      close();
    }}>
      <Field label="Choose file (up to 4 MiB)" name="file" type="file" accept="application/pdf" required />
    </TaskForm>}
  </Editor>;
}

export function MediaLibrary({ route }: { route: string }) {
  const [uploading, setUploading] = useState(false);
  const [uploadCount, setUploadCount] = useState(0);
  const [uploadedFilename, setUploadedFilename] = useState('');
  const folderPart = route.startsWith(foldersHref + '/') ? route.slice(foldersHref.length + 1) : '';
  let sku = '';
  try { sku = decodeURIComponent(folderPart); } catch { /* Keep malformed links inside the library. */ }
  const folders = route === '#media/products' || route === foldersHref || Boolean(folderPart);
  const product = useResource<{ name: string }>(sku ? '/admin/products/' + encodeURIComponent(sku) : '');
  return <div className="media-library">
    <nav className="panel media-library-nav" aria-label="Media views">
      <a href="#media" aria-current={folders ? undefined : 'page'}><Images size={17} aria-hidden="true" /> All media</a>
      <a href={foldersHref} aria-current={folders ? 'page' : undefined}><Folder size={17} aria-hidden="true" /> Product folders</a>
    </nav>
    <div className="panel media-library-content">
      <div className="media-library-heading">
        <nav className="media-breadcrumbs" aria-label="Media location">
          {folders ? <a href="#media">Media library</a> : <span>Media library</span>}
          {folders && <><ChevronRight size={15} aria-hidden="true" />
            {sku ? <a href={foldersHref}>Product folders</a> : <span aria-current="page">Product folders</span>}
          </>}
          {sku && <><ChevronRight size={15} aria-hidden="true" />
            <strong aria-current="page">{product.data?.name ?? sku}</strong>
          </>}
        </nav>
        <Button variant="primary" disabled={Boolean(sku && !product.data)} onClick={() => setUploading(true)}>
          <Upload size={16} aria-hidden="true" /> {sku ? 'Upload to this folder' : 'Upload to product'}
        </Button>
      </div>
      {uploadCount > 0 && <p className="media-upload-feedback" role="status">{uploadCount === 1 ? 'File uploaded.' : uploadCount + ' files uploaded.'}</p>}
      {uploadedFilename && <p className="live-help">Latest upload <strong>{uploadedFilename}</strong></p>}
      {sku && !product.data ? <LoadState error={product.error} retry={product.reload} />
        : folders && !sku ? <FolderBrowser /> : <FileBrowser sku={sku || undefined} key={uploadCount} />}
    </div>
    {uploading && (sku && product.data
      ? <FolderUpload sku={sku} name={product.data.name} close={() => setUploading(false)}
          uploaded={filename => {
            setUploadedFilename(filename ?? '');
            setUploadCount(n => n + 1);
          }} />
      : <Editor title="Choose an upload destination" close={() => setUploading(false)}>
          <ProductUploadPicker hrefForSku={mediaFolderHref} />
        </Editor>)}
  </div>;
}
