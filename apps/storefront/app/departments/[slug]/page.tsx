import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { departmentIcons } from '@silver-medical/ui/icons';
import { catalogueTaxonomy,connected,products } from '../../../features/connected/server';
import { departmentCopy, departmentName } from '../../../features/catalogue/catalogue';
import { CataloguePage } from '../../../features/catalogue/catalogue-page';
import type { SearchValues } from '../../../features/catalogue/filters';

type Parameters = { params: Promise<{ slug: string }> };
export const dynamic = 'force-dynamic';

async function departmentFor(params: Parameters['params']) {
  const { slug } = await params;
  const known=departmentIcons.find(item => item.id === slug);
  const configured=(await catalogueTaxonomy()).find(node=>node.depth===0 && node.id===slug);
  if (known) return {id:known.id,label:configured?.name ?? known.label,description:departmentCopy[known.id],image:'/images/banners/'+known.id+'-desktop.webp'};
  if (configured) return {id:slug,label:configured.name,description:'Browse products in the '+configured.name+' department.',image:'/images/banners/clinical-workspace-desktop.webp'};
  if (connected() && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    const result=await products(new URLSearchParams({department:slug,limit:'1'}));
    if (result.total) return {id:slug,label:departmentName(slug),description:'Browse products in the '+departmentName(slug)+' department.',image:'/images/banners/clinical-workspace-desktop.webp'};
  }
  notFound();
}

export async function generateMetadata({ params }: Parameters): Promise<Metadata> {
  const { id, label,description,image } = await departmentFor(params);
  return {
    title: label + ' supplies', description,
    alternates: { canonical: '/departments/' + id },
    openGraph: { title: label + ' | SilverMedical', description,
      url: '/departments/' + id, images: [image] },
  };
}

export default async function Page({ params, searchParams }: Parameters & { searchParams: Promise<SearchValues> }) {
  const department = await departmentFor(params);
  return <CataloguePage department={department.id} values={await searchParams} />;
}
