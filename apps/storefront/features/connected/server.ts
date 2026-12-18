import 'server-only';
import { cache } from 'react';
import { connection } from 'next/server';
import { cookies } from 'next/headers';
import type { TaxonomyNode } from '@silver-medical/contracts/taxonomy';
import { mediaSrcSet } from '@silver-medical/contracts/media-project';
import { departmentName } from '../catalogue/catalogue';
import type { CatalogueProduct } from '../catalogue/catalogue';
import type { ProductRow } from './types';
import type { OpenMarket } from '@silver-medical/contracts';
import { majorUnits } from '@silver-medical/contracts/money';

export const connected = () => Boolean(process.env.SILVER_COMMERCE_API_URL);

export async function deliveryTerritory() {
  const selected = (await cookies()).get('sm_delivery_area')?.value;
  const markets = await openMarkets();
  return markets.find(market=>market.territory===selected)?.territory ??
    markets.find(market=>market.territory==='GB')?.territory ?? markets[0]?.territory ?? 'GB';
}

export function apiBase() {
  const url = new URL(process.env.SILVER_COMMERCE_API_URL!);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid commerce API origin');
  return url.origin + '/api/v1';
}

async function request(path: string) {
  await connection();
  return fetch(apiBase() + path, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
}

export const openMarkets = cache(async (): Promise<OpenMarket[]> => {
  if (!connected()) return [];
  const response = await request('/markets');
  if (!response.ok) throw new Error('Sales destinations unavailable');
  return (await response.json() as { items: OpenMarket[] }).items;
});

export const catalogueTaxonomy = cache(async (): Promise<TaxonomyNode[]> => {
  if (!connected()) return [];
  const response = await request('/catalog/taxonomy?territory=' + await deliveryTerritory());
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Catalogue structure unavailable');
  return (await response.json() as { items: TaxonomyNode[] }).items;
});

function product(row: ProductRow): CatalogueProduct {
  const image = row.image;
  const thumbnail = image?.startsWith('/api/v1/media/')
    ? image + (image.includes('?') ? '&' : '?') + 'size=thumb'
    : undefined;
  return {
    id: row.sku, sku: row.sku, slug: row.slug, name: row.name, department: row.department, category: departmentName(row.department),
    pack: row.pack, price: majorUnits(row.pricePence,row.currency), currency: row.currency, art: 0, image, thumbnail,
    imageSrcSet: mediaSrcSet(row.sizes), images: row.images, description: row.description,
    descriptionContent: row.descriptionContent,
    productData: row.productData, buying: row.buying,
    variant: row.variant, family: row.family, stock: row.stock, professional: row.professional, manufacturerRef: row.manufacturerRef, requiredEntitlement:row.requiredEntitlement, documents:row.documents,
    publication: row.sample ? 'sample' : 'approved', shoppingFeedApproved: false,
  };
}

export async function products(params = new URLSearchParams()) {
  if (!params.has('territory')) params.set('territory',await deliveryTerritory());
  const response = await request('/catalog/products?' + params);
  if (!response.ok) throw new Error('Catalogue unavailable');
  const data = await response.json() as { items: ProductRow[]; total: number };
  return { items: data.items.map(product), total: data.total };
}

export async function productVariants(family:string) {
  const variants:CatalogueProduct[]=[];
  for (let offset=0;;offset+=250) {
    const page=await products(new URLSearchParams({family,limit:'250',offset:String(offset)}));
    variants.push(...page.items);
    if (!page.items.length || offset+page.items.length>=page.total) return variants;
  }
}

export async function getPublishedProduct(key: string) {
  const response = await request('/catalog/products/' + encodeURIComponent(key) + '?territory=' + await deliveryTerritory());
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error('Product unavailable');
  return product(await response.json() as ProductRow);
}

export async function feedProducts() {
  const items: CatalogueProduct[] = [];
  for (let offset=0;;offset+=250) {
    const response = await request('/catalog/feed?territory=GB&professional=false&limit=250&offset='+offset);
    if (!response.ok) throw new Error('Feed unavailable');
    const data = await response.json() as { items: ProductRow[];total:number };
    items.push(...data.items.filter(row => !row.sample && !row.professional && !row.requiredEntitlement).map(product));
    if (!data.items.length || offset + data.items.length >= data.total) return items;
  }
}
