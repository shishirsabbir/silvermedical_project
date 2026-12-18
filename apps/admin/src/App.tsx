import { lazy, Suspense, useEffect, useState } from 'react';
import { Dialog, Drawer } from '@silver-medical/ui/overlays';
import { ArrowRight, ChevronRight, LayoutGrid, Menu, PanelLeft, SlidersHorizontal } from 'lucide-react';
import { ActionButton, AreaTile, PageHeader, ProductRow, RecordDialog, RecordTable, SearchBox, SectionHeading, WorkspaceBrandLink, sections, type Section, workAreas } from './components';
import { findRecords, records, reviewQueue, statuses, type SampleRecord } from './sample-data';
import { ThemeGuide } from './ThemeGuide';
import { EditorImages, type EditorImage } from './live/editor-images';
import { editProductHref, newProductHref } from './live/product-routes';

const ProductAuthoringPage = lazy(() => import('./live/product-editor'));

function currentSection(): Section {
  const key = window.location.hash.slice(1);
  return Object.hasOwn(sections, key) ? key as Section : 'overview';
}

function Navigation({ section, close }: { section: Section; close?: () => void }) {
  function link(key: Section) {
    const { icon: Icon, label } = sections[key];
    return <a key={key} href={'#' + key} aria-current={section === key ? 'page' : undefined} onClick={close}>
      <Icon size={19} aria-hidden="true" /><span>{label}</span>{key === 'reviews' && <small>{reviewQueue.length}</small>}
    </a>;
  }
  return <div className="nav-content">
    <WorkspaceBrandLink onClick={close} />
    <nav aria-label="Staff navigation">
      <p>Workspace</p>{link('overview')}{link('catalogue')}{link('catalogue/new')}{workAreas.filter(area => area.id !== 'catalogue').map(area => link(area.id))}
      <p>Design</p>{link('theme')}
    </nav>
    <div className="nav-foot"><span className="staff-monogram">SM</span><span><strong>Staff workspace</strong><small>Local theme preview</small></span></div>
  </div>;
}

type OpenRecord = (item: SampleRecord) => void;

function PreviewNote({ href }: { href: string }) {
  return <p className="editor-preview-note" id="editor-preview-note">Theme preview. To save products and images, {location.protocol === 'file:'
    ? <>run <code>npm run dev</code> and open the Staff URL printed in the terminal</>
    : <a href={location.pathname + href}>open the staff workspace</a>}.
  </p>;
}

function PreviewGallery({ item, onClose }: { item: SampleRecord; onClose: () => void }) {
  const [images, setImages] = useState<EditorImage[]>(() => [{
    key: item.sku, filename: item.filename,
    stored: { id: item.sku, filename: item.filename, primary: true, withdrawn: false, kind: 'image', url: item.image, thumbUrl: item.image },
  }]);
  const [primary, setPrimary] = useState(item.sku);
  function remove(key: string) {
    const next = images.flatMap(photo => photo.key !== key ? [photo] : photo.stored ? [{ ...photo, removed: true }] : []);
    setImages(next);
    if (key === primary) setPrimary(next.find(photo => !photo.removed)?.key ?? '');
  }
  return <Dialog open title={item.name} description={item.sku} onOpenChange={open => { if (!open) onClose(); }}>
    <PreviewNote href={editProductHref(item.sku, true)} />
    <EditorImages images={images} primary={primary} busy={false}
      onAdd={added => setImages(current => [...current, ...added])}
      onPrimary={setPrimary} onRemove={remove}
      onUndo={key => setImages(current => current.map(photo => photo.key === key ? { ...photo, removed: false } : photo))} />
  </Dialog>;
}

function Finder({ onOpen }: { onOpen: OpenRecord }) {
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [status, setStatus] = useState('');
  const matches = findRecords(query, status);
  return <aside className="finder panel" aria-label="Product finder">
    <div className="finder-head">
      <SectionHeading title="Product finder" />
      <SearchBox label="Find products" value={query} onChange={setQuery} placeholder="Search name or SKU" />
      <ActionButton onClick={() => setFilterOpen(!filterOpen)} aria-expanded={filterOpen} aria-controls="finder-filters">
        <SlidersHorizontal size={16} />{status ? 'Filters · 1' : 'Filters'}
      </ActionButton>
      <div id="finder-filters" hidden={!filterOpen}><label className="filter-label">Review status
        <select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>
          {statuses.map(value => <option key={value}>{value}</option>)}</select>
      </label></div>
    </div>
    <div className="finder-results"><p className="result-count" aria-live="polite">{matches.length} {matches.length === 1 ? 'record' : 'records'}</p>
      {matches.map(item => <ProductRow key={item.sku} item={item} onOpen={onOpen} />)}
      {!matches.length && <div className="empty"><p>No matching products.</p><ActionButton variant="secondary" onClick={() => { setQuery(''); setStatus(''); }}>Clear filters</ActionButton></div>}
    </div>
  </aside>;
}

function Overview({ onOpen }: { onOpen: OpenRecord }) {
  return <div className="overview-layout"><div className="work-column">
    <section><SectionHeading title="Work areas" />
      <div className="area-grid">{workAreas.map(area => <AreaTile key={area.id} area={area} />)}</div>
    </section>
    <section className="queue panel">
      <SectionHeading title="Awaiting review"><a className="text-link" href="#reviews">View queue <ArrowRight size={14} /></a></SectionHeading>
      <RecordTable items={reviewQueue} onOpen={onOpen} />
    </section>
  </div><Finder onOpen={onOpen} /></div>;
}

function RecordsView({ section, onOpen }: { section: 'catalogue' | 'inventory' | 'reviews' | 'media'; onOpen: OpenRecord }) {
  const [query, setQuery] = useState('');
  const source = section === 'reviews' ? reviewQueue : records;
  const matches = findRecords(query, '', source);
  return <section className="records-view panel">
    <div className="records-header"><h2>{section === 'media' ? 'Product images' : 'Product records'}</h2>
      <SearchBox label="Search this section" placeholder="Search name or SKU" value={query} onChange={setQuery} /></div>
    {matches.length === 0 ? <div className="empty" role="status"><p>No matching records.</p><ActionButton variant="secondary" onClick={() => setQuery('')}>Clear search</ActionButton></div>
      : section === 'media' ? <div className="media-grid">{matches.map(item => <button key={item.sku} onClick={() => onOpen(item)}><img src={item.image} alt="" /><strong>{item.name}</strong><small>{item.sku}</small></button>)}</div>
      : <RecordTable items={matches} onOpen={onOpen} inventory={section === 'inventory'} />}
  </section>;
}

export function App() {
  const [section, setSection] = useState(currentSection);
  const [menuOpen, setMenuOpen] = useState(false);
  const [record, setRecord] = useState<SampleRecord | null>(null);
  useEffect(() => {
    function change() {
      setSection(currentSection()); setMenuOpen(false); setRecord(null);
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => { document.title = sections[section].label + ' · Silver Medical Staff'; }, [section]);
  return <div className="workspace-shell">
    <a className="skip" href="#staff-main" onClick={event => { event.preventDefault(); document.getElementById('staff-main')?.focus(); }}>Skip to workspace</a>
    <aside className="pine-sidebar"><Navigation section={section} /></aside>
    <div className="workspace">
      <header className="topbar">
        <div className="crumbs">
          <Drawer title="Staff navigation" open={menuOpen} onOpenChange={setMenuOpen} trigger={<button className="mobile-menu" aria-label="Open staff navigation"><Menu size={20} /></button>}>
            <Navigation section={section} close={() => setMenuOpen(false)} />
          </Drawer>
          <PanelLeft className="crumb-icon" aria-hidden="true" size={16} /><span>Workspace</span><ChevronRight size={13} aria-hidden="true" /><strong>{sections[section].label}</strong>
        </div>
        <span className="preview-label"><i aria-hidden="true" />Theme preview</span>
      </header>
      <main id="staff-main" tabIndex={-1}>
        {section !== 'catalogue/new' && <PageHeader section={section} />}
        {section === 'overview' ? <Overview onOpen={setRecord} /> :
          section === 'catalogue/new' ? <>
            <PreviewNote href={newProductHref} />
            <Suspense fallback={<p role="status">Opening product editor…</p>}>
              <ProductAuthoringPage preview />
            </Suspense>
          </> :
          section === 'theme' ? <ThemeGuide /> : <RecordsView key={section} section={section} onOpen={setRecord} />}
        <footer className="main-footer"><span>Silver Medical</span><a href="#theme"><LayoutGrid size={13} aria-hidden="true" />Pine &amp; Pearl</a></footer>
      </main>
    </div>
    {section === 'media' && record
      ? <PreviewGallery key={record.sku} item={record} onClose={() => setRecord(null)} />
      : <RecordDialog item={record} onClose={() => setRecord(null)} />}
  </div>;
}
