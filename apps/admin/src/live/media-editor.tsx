import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from 'tilework-ui';
import { createImageProject, sourceId, validateImageProject, type ImageProject, type StoredImageProject } from '@silver-medical/contracts/media-project';
import { api, useResource } from './api';
import { closeSources, loadSources, prepareEditedImage, webpFilename, type ImageSources } from './image-canvas';
import { readDraft, writeDraft, type ImageDraft } from './image-drafts';
import ImageStudio from './image-studio';
import { ImageStudioPage } from './image-studio-page';
import { catalogueCanvas, fitProjectToCanvas } from './image-edits';
import { uploadImage, type PreparedImage } from './image-upload';
import { LoadState } from './kit';
import { mediaFolderHref, type LibraryAsset } from './media-library';

interface ImageSession {
  project: ImageProject;
  sources: ImageSources;
  serverIds: Set<string>;
  recovered: boolean;
}

export default function MediaEditor({ id, staffId, fromFolder }: { id: string; staffId: string; fromFolder: boolean }) {
  const path = '/admin/media/' + encodeURIComponent(id);
  const file = useResource<LibraryAsset>(path);
  if (!file.data) return <div className="media-studio-state"><LoadState error={file.error} retry={file.reload} /></div>;
  const back = fromFolder ? mediaFolderHref(file.data.sku) : '#media';
  if (file.data.withdrawn || file.data.kind !== 'image') return <div className="media-studio-state">
    <p>This file is unavailable for image editing.</p><a href={back}>Back to media library</a>
  </div>;
  return <StoredEditor file={file.data} path={path} draftKey={staffId + ':' + id} back={back} fromFolder={fromFolder} />;
}

function StoredEditor({ file, path, draftKey, back, fromFolder }: {
  file: LibraryAsset; path: string; draftKey: string; back: string; fromFolder: boolean;
}) {
  const [state, setState] = useState<{ session?: ImageSession; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const [version, setVersion] = useState(file.productVersion);
  const [copy, setCopy] = useState<{ id: string; project: ImageProject; name: string }>();
  const [recoveryNote, setRecoveryNote] = useState('');
  const pending = useRef<{ project: ImageProject; upload: PreparedImage }>(undefined);
  const draft = useRef<ImageDraft>(undefined);
  const writtenDraft = useRef<ImageDraft>(undefined);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let sources: ImageSources | undefined;
    async function open() {
      const descriptor = await api<StoredImageProject>(path + '/editor', { signal });
      const serverBlobs = new Map<string, Blob>();
      for (const source of descriptor.sources) {
        if (!sourceId(source.id)) throw new Error('The image source is invalid.');
        const response = await fetch(source.url, { signal, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error('An editable image source could not be loaded.');
        serverBlobs.set(source.id, await response.blob());
      }
      const recovery = await readDraft(draftKey).catch(() => undefined);
      let recovered = false;
      let project = descriptor.project;
      if (recovery) {
        try {
          const next = validateImageProject(recovery.project);
          const blobs = new Map([...recovery.extraSources, ...serverBlobs]);
          if (next.layers.some(layer => layer.type === 'image' && !blobs.has(layer.source))) throw new Error('Missing source');
          sources = await loadSources(blobs, signal);
          project = next;
          recovered = true;
        } catch { if (!signal.aborted) setRecoveryNote('The local edit could not be recovered. The saved image is open.'); }
      }
      sources ??= await loadSources(serverBlobs, signal);
      if (signal.aborted) { closeSources(sources); return; }
      if (!project) {
        const [sourceId, source] = sources.entries().next().value ?? [];
        if (!source || !sourceId) throw new Error('The saved image has no source.');
        project = fitProjectToCanvas(createImageProject(source.bitmap.width, source.bitmap.height, sourceId, 'Original image'), catalogueCanvas);
      }
      setState({ session: { project, sources, recovered, serverIds: new Set(serverBlobs.keys()) } });
    }
    void open().catch(error => { if (!signal.aborted) setState({ error: error.message }); });
    return () => { controller.abort(); if (sources) closeSources(sources); };
  }, [path, draftKey, file.filename, attempt]);

  useEffect(() => {
    function flush() {
      window.clearTimeout(timer.current);
      if (draft.current && draft.current !== writtenDraft.current) void writeDraft(draftKey, draft.current).catch(() => {});
    }
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [draftKey]);

  function edit(project: ImageProject, sources: ImageSources) {
    const extraSources = new Map<string, Blob>();
    for (const layer of project.layers) {
      if (layer.type !== 'image' || state.session?.serverIds.has(layer.source)) continue;
      const source = sources.get(layer.source);
      if (source) extraSources.set(layer.source, source.blob);
    }
    const snapshot = { project, extraSources };
    draft.current = snapshot;
    setRecoveryNote('');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void writeDraft(draftKey, snapshot).then(() => {
        writtenDraft.current = snapshot;
        if (draft.current === snapshot) setRecoveryNote('Local edit saved in this browser.');
      }).catch(() => {
        if (draft.current === snapshot) setRecoveryNote('This browser could not store a local edit. Save a copy to keep your changes.');
      });
    }, 300);
  }

  if (!state.session) return <div className="media-studio-state"><a href={back}>Back to media library</a>
    <LoadState error={state.error} retry={() => { setState({}); setAttempt(attempt + 1); }} />
  </div>;

  const { session } = state;
  const backLink = <a className="tilework-button" data-variant="default" href={back}>
    <ArrowLeft size={16} aria-hidden="true" /> {fromFolder ? 'Back to folder' : 'Back to media library'}
  </a>;
  return <ImageStudioPage onExit={() => { window.location.hash = back; }}><ImageStudio key={attempt} initial={session.project} filename={file.filename} sources={session.sources}
    back={backLink} submitLabel="Save copy" onEdit={edit} submit={async project => {
      if (copy?.project === project) return;
      if (pending.current?.project !== project) {
        pending.current = { project, upload: await prepareEditedImage(project, session.sources, webpFilename(file.filename, '-edited')) };
      }
      let stored;
      try { stored = await uploadImage(file.sku, pending.current.upload, version); }
      catch (error) {
        if ((error as { status?: number }).status === 409) {
          const latest = await api<LibraryAsset>(path);
          if (!latest.withdrawn && latest.productVersion !== version) {
            setVersion(latest.productVersion);
            throw new Error('This product changed while you edited. Review the image and select Save copy again.');
          }
        }
        throw error;
      }
      setVersion(stored.productVersion);
      setCopy({ id: stored.id, project, name: stored.filename });
      pending.current = undefined;
      draft.current = undefined;
      writtenDraft.current = undefined;
      setRecoveryNote('');
      window.clearTimeout(timer.current);
      void writeDraft(draftKey).catch(() => {});
    }}>
    <div className="image-copy-setup">
      {copy ? <p role="status"><strong>{copy.name}</strong> saved to {file.sku}. <a href={'#media/edit/' + copy.id + (fromFolder ? '/folder' : '')}>Open copy</a></p>
        : <p>{file.nextImageFilename && <>Next copy <strong>{file.nextImageFilename}</strong>. </>}Saving a copy moves the product to draft for review.</p>}
      {recoveryNote && <p role="status">{recoveryNote}</p>}
      {!copy && session.recovered && <>
        <p role="status">Local edits restored.</p>
        <Button type="button" variant="default" onClick={async () => {
          window.clearTimeout(timer.current);
          try {
            await writeDraft(draftKey);
            draft.current = undefined;
            writtenDraft.current = undefined;
            setRecoveryNote('');
            setState({});
            setAttempt(attempt + 1);
          } catch { setRecoveryNote('The browser could not discard the local edit.'); }
        }}>Discard local edits</Button>
      </>}
    </div>
  </ImageStudio></ImageStudioPage>;
}
