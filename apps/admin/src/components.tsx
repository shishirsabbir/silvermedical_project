import { Button, LinkButton, SearchField, type ButtonProps, type LinkButtonProps } from '@silver-medical/ui/controls';
import { Dialog } from '@silver-medical/ui/overlays';
import { ArrowUpRight, Boxes, ChevronRight, ClipboardCheck, Images, Layers3, LayoutDashboard, Palette, Plus, type LucideIcon } from 'lucide-react';
import { type ReactNode } from 'react';
import { records, reviewQueue, type ReviewStatus, type SampleRecord } from './sample-data';
import { PearlRibbon } from './PearlRibbon';
import brandMark from '../../storefront/public/brand/silver-medical-mark.svg';
import { newProductHref } from './live/product-routes';

export function AddProductLink() {
  return <ActionLink href={newProductHref}><Plus aria-hidden="true" />Add product</ActionLink>;
}

export function WorkspaceBrandLink({ onClick }: { onClick?: () => void }) {
  return (
    <a href="#overview" className="brand-link" onClick={onClick} aria-label="WorkSpace overview">
      <img src={brandMark} alt="" width={36} height={36} />
      <span className="workspace-wordmark">Work<strong>Space</strong></span>
    </a>
  );
}

export const sections = {
  overview: { label: 'Overview', icon: LayoutDashboard },
  catalogue: { label: 'Product catalogue', icon: Layers3 },
  'catalogue/new': { label: 'Add product', icon: Plus },
  inventory: { label: 'Stock register', icon: Boxes },
  reviews: { label: 'Review queue', icon: ClipboardCheck },
  media: { label: 'Product images', icon: Images },
  theme: { label: 'Theme guide', icon: Palette },
} satisfies Record<string, {label: string; icon: LucideIcon}>;
export type Section = keyof typeof sections;

export const workAreas = [
  { id: 'catalogue', tone: 'lilac', detail: `${records.length} product records` },
  { id: 'inventory', tone: 'peach', detail: 'Stock by SKU' },
  { id: 'reviews', tone: 'blue', detail: `${reviewQueue.length} awaiting review` },
  { id: 'media', tone: 'mint', detail: 'Product photography' },
] as const;

export function StatusBadge({ status }: { status: ReviewStatus }) {
  return <span className="status-badge" data-status={status}><i aria-hidden="true" />{status}</span>;
}

export function ActionButton(props: ButtonProps) {
  return <Button {...props} className={'staff-button ' + (props.className ?? '')} />;
}

export function ActionLink({ className = '', ...props }: LinkButtonProps) {
  return <LinkButton {...props} className={'staff-button ' + className} />;
}

export function SearchBox({ value, onChange, placeholder, label }: {
  value: string; onChange: (term: string) => void; placeholder: string; label: string;
}) {
  return <SearchField className="staff-search" hideLabel label={label} placeholder={placeholder}
    value={value} onChange={event => onChange(event.target.value)} />;
}

export function PageHeader({ section }: { section: Section }) {
  const titles: Record<Section, [string, string]> = {
    overview: ['Operations overview', 'Catalogue, inventory and review queues'],
    catalogue: ['Product catalogue', 'Sample product records'],
    'catalogue/new': ['Add product', 'Product catalogue'],
    inventory: ['Stock register', 'Sample warehouse balances'],
    reviews: ['Review queue', 'Products awaiting catalogue review'],
    media: ['Product images', 'Product photography'],
    theme: ['Pine & Pearl', 'Staff theme guide'],
  };
  const [title, subtitle] = titles[section];
  return <header className={'page-hero' + (section === 'catalogue/new' ? ' authoring-hero' : '')}>
    <PearlRibbon />
    <div className="hero-copy"><p>{subtitle}</p><h1>{title}</h1></div>
    {['overview','catalogue','media'].includes(section) && <AddProductLink />}
  </header>;
}

export function AreaTile({ area }: { area: typeof workAreas[number] }) {
  const { icon: Icon, label } = sections[area.id];
  return <a className="area-tile" href={'#' + area.id}>
    <span className={'tile-icon ' + area.tone}><Icon aria-hidden="true" /></span>
    <span className="tile-label"><strong>{label}</strong><small>{area.detail}</small></span>
    <ChevronRight className="tile-arrow" aria-hidden="true" size={16} />
  </a>;
}

export function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="section-heading"><h2>{title}</h2>{children}</div>;
}

export function ProductRow({ item, onOpen }: { item: SampleRecord; onOpen: (item: SampleRecord) => void }) {
  return <button className="product-row" onClick={() => onOpen(item)}>
    <img src={item.image} width="52" height="52" alt="" />
    <span><strong>{item.name}</strong><small>{item.sku}</small></span>
    <ChevronRight size={16} aria-hidden="true" />
  </button>;
}

export function RecordTable({ items, onOpen, inventory = false }: {
  items: SampleRecord[]; onOpen: (item: SampleRecord) => void; inventory?: boolean;
}) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Product records">
    <table className="record-table">
      <thead><tr><th scope="col">Product</th><th scope="col">{inventory ? 'Units in stock' : 'Status'}</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
      <tbody>{items.map(item => <tr key={item.sku}><td><strong>{item.name}</strong><small>{item.sku}</small></td>
        <td>{inventory ? item.stock : <StatusBadge status={item.status} />}</td>
        <td><button className="open-record" aria-label={'Inspect ' + item.name} onClick={() => onOpen(item)}><ArrowUpRight size={16} /></button></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function RecordDialog({ item, onClose }: { item: SampleRecord | null; onClose: () => void }) {
  if (!item) return null;
  return <Dialog open title={item.name} description="Sample product record" onOpenChange={open => { if (!open) onClose(); }}>
    <img className="detail-photo" src={item.image} alt={item.name} />
    <dl className="record-details">
      <div><dt>SKU</dt><dd>{item.sku}</dd></div><div><dt>Department</dt><dd>{item.department}</dd></div>
      <div><dt>Pack</dt><dd>{item.pack}</dd></div><div><dt>Units in stock</dt><dd>{item.stock}</dd></div>
      <div><dt>Sample review status</dt><dd><StatusBadge status={item.status} /></dd></div>
    </dl>
  </Dialog>;
}
