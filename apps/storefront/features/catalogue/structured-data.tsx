import type { BreadcrumbItem } from '@silver-medical/ui/navigation';
import type { CatalogueProduct } from './catalogue';

const origin = 'https://silvermedical.co.uk';

function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export function BreadcrumbData({ items }: { items: BreadcrumbItem[] }) {
  return <JsonLd data={{
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem', position: index + 1, name: item.label, item: new URL(item.href ?? '/', origin).href,
    })),
  }} />;
}

export function ProductData({ product }: { product: CatalogueProduct }) {
  const gtin = product.productData?.gtin;
  return <JsonLd data={{
    '@context': 'https://schema.org', '@type': 'Product',
    name: product.name, sku: product.sku, description: product.description, category: product.category,
    image: product.images?.length ? product.images.map(photo => new URL(photo.url, origin).href)
      : product.image ? new URL(product.image, origin).href : undefined,
    url: new URL('/products/' + product.slug, origin).href,
    ...(product.productData?.brand ? { brand: { '@type': 'Brand', name: product.productData.brand } } : {}),
    ...(gtin ? { ['gtin' + gtin.length]: gtin } : {}),
    ...(product.manufacturerRef && product.productData ? { mpn: product.manufacturerRef } : {}),
  }} />;
}
