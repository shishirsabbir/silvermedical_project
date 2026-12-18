import type { Metadata } from 'next';
import Link from 'next/link';
import { DepartmentIcon, departmentIcons } from '@silver-medical/ui/icons';
import { TaxonomyIcon } from '@silver-medical/ui/taxonomy-icon';
import { Breadcrumbs } from '@silver-medical/ui/navigation';
import { BannerPicture } from '../../features/assets/banner-picture';
import { collectionBanners, departmentBanners } from '../../features/assets/banners';
import { catalogueTaxonomy } from '../../features/connected/server';
import { BreadcrumbData } from '../../features/catalogue/structured-data';
import '../../features/catalogue/catalogue.css';

export const metadata: Metadata = {
  title: 'Shop by department', description: 'Explore the SilverMedical departments, from diagnostics and consumables to laboratory equipment.',
  alternates: { canonical: '/departments' },
};

export default async function Page() {
  const nodes = (await catalogueTaxonomy()).filter(node => node.depth === 0);
  const trail = [{ label: 'Home', href: '/' }, { label: 'Departments', href: '/departments' }];
  return <main className="cat-page cat-wrap" id="main">
    <Breadcrumbs items={trail} /><BreadcrumbData items={trail} />
    <header className="cat-directory-intro"><p className="cat-kicker">The Silver Edit</p><h1>Shop by department.</h1>
      <p>Find instruments, equipment and everyday supplies for your practice.</p></header>
    <div className="cat-directory-grid">
      {departmentIcons.map(({ id, label }) => {
        const art = departmentBanners.find(item => item.id === id)!;
        const node = nodes.find(option => option.id === id);
        return <Link key={id} href={'/departments/' + id}><BannerPicture asset={art} alt="" />
          <span>{node ? <TaxonomyIcon name={node.icon} size={22} /> : <DepartmentIcon name={id} size={22} />}
            {node?.name ?? label}</span></Link>;
      })}
      {nodes.filter(node => !departmentIcons.some(option => option.id === node.id)).map(node =>
        <Link key={node.id} href={'/departments/' + node.slug}><BannerPicture asset={collectionBanners.workspace} alt="" />
          <span><TaxonomyIcon name={node.icon} size={22} />{node.name}</span>
        </Link>
      )}
    </div>
  </main>;
}
