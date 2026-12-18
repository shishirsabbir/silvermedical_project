import Link from 'next/link';
import { ArrowDown, ChevronRight, LayoutGrid } from 'lucide-react';
import { Breadcrumbs, type BreadcrumbItem } from '@silver-medical/ui/navigation';
import { DepartmentIcon, departmentIcons } from '@silver-medical/ui/icons';
import { TaxonomyIcon } from '@silver-medical/ui/taxonomy-icon';
import { BannerPicture } from '../assets/banner-picture';
import { collectionBanners, departmentBanners } from '../assets/banners';
import { departmentCopy, departmentName } from './catalogue';
import { CatalogueResults } from './catalogue-results';
import { parseFilters, type SearchValues } from './filters';
import { BreadcrumbData } from './structured-data';
import './catalogue.css';
import { catalogueTaxonomy, connected, products } from '../connected/server';

export async function CataloguePage({ department, values }: { department?: string; values: SearchValues }) {
  const filters = parseFilters(values);
  const taxonomy = await catalogueTaxonomy();
  const departmentNodes = taxonomy.filter(node => node.depth === 0);
  const byId = new Map(taxonomy.map(node => [node.id, node]));
  const root = department ? byId.get(department) : undefined;
  const current = taxonomy.find(node => node.id === filters.taxonomy && node.depth > 0 && node.department === department);
  filters.taxonomy = current?.id ?? '';
  const children = root ? taxonomy.filter(node => node.parentId === (current?.id ?? root.id)) : [];
  const branches = [];
  for (let node = current; node && node.depth > 0; node = node.parentId ? byId.get(node.parentId) : undefined) {
    branches.unshift(node);
  }
  let result;
  if (connected()) {
    const query = new URLSearchParams({ limit:'6', offset:String((Math.min(filters.page,100000) - 1) * 6) });
    if (department) query.set('department',department);
    if (current) query.set('taxonomy',current.id);
    if (filters.q) query.set('query',filters.q);
    if (filters.stock) query.set('available', String(filters.stock === 'available'));
    if (filters.access) query.set('professional',String(filters.access === 'professional'));
    if (filters.sort) query.set('sort',filters.sort);
    result = await products(query);
    const last = Math.max(1,Math.ceil(result.total/6));
    if (filters.page > last) {
      filters.page = last; query.set('offset',String((last - 1) * 6));
      result = await products(query);
    }
  }
  const selected = departmentIcons.find(item => item.id === department);
  const art = departmentBanners.find(item => item.id === department) ?? collectionBanners.workspace;
  const path = department ? '/departments/' + department : '/shop';
  const departmentTitle = root?.name ?? (department ? departmentName(department) : '');
  const title = current?.name ?? (department ? departmentTitle : 'The practice catalogue.');
  const branchUrl = (id: string) => path + '?taxonomy=' + encodeURIComponent(id);
  const trail: BreadcrumbItem[] = [{ label: 'Home', href: '/' }, { label: 'Catalogue', href: '/shop' }];
  if (department) trail.push({ label: departmentTitle, href: path });
  for (const branch of branches) trail.push({ label: branch.name, href: branchUrl(branch.id) });
  return <main id="main" className="cat-page">
    <div className="cat-wrap"><Breadcrumbs items={trail} /></div>
    <BreadcrumbData items={trail} />
    <header className="cat-mast">
      <div className="cat-mast-copy">
        <p className="cat-kicker">{department ? 'Shop by department' : 'The Silver Edit'}</p>
        <h1>{title}</h1>
        <p>{current ? 'Compare products and pack options in this selection.' : selected ? departmentCopy[selected.id] : department ? 'Browse available products and compare the packs in this department.' : 'Explore instruments, equipment and everyday essentials across the catalogue.'}</p>
        <a className="cat-jump" href="#catalogue-products">Browse products <ArrowDown size={15} aria-hidden="true" /></a>
      </div>
      <BannerPicture asset={art} priority alt="" />
    </header>
    <div className="cat-wrap cat-layout">
      <aside className="cat-departments">
        <h2>Departments</h2>
        <nav aria-label="Catalogue departments">
          <Link href="/shop" aria-current={!department ? 'page' : undefined}><LayoutGrid size={20} aria-hidden="true" />All departments</Link>
          {departmentIcons.map(({ id, label }) => {
            const node = byId.get(id);
            return <Link href={'/departments/' + id} key={id} aria-current={id === department ? 'page' : undefined}>
              {node ? <TaxonomyIcon name={node.icon} size={21} /> : <DepartmentIcon name={id} size={21} />}
              {node?.name ?? label}
            </Link>;
          })}
          {departmentNodes.filter(node => !departmentIcons.some(option => option.id === node.id)).map(node =>
            <Link key={node.id} href={'/departments/' + node.slug} aria-current={node.id === department ? 'page' : undefined}>
              <TaxonomyIcon name={node.icon} size={21} />{node.name}
            </Link>
          )}
        </nav>
      </aside>
      <div className="cat-selection">
        {children.length > 0 && <nav aria-label="Browse this department" className="cat-taxonomy">
          {children.map(node => <Link key={node.id} href={branchUrl(node.id)}>
            <span className="cat-taxonomy-icon"><TaxonomyIcon name={node.icon} size={23} /></span>
            <strong>{node.name}</strong><ChevronRight size={17} aria-hidden="true" />
          </Link>)}
        </nav>}
        <CatalogueResults filters={filters} path={path} department={department} serverResult={result} />
      </div>
    </div>
  </main>;
}
