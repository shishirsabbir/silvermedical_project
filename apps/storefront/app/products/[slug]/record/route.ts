import { getProduct } from '../../../../features/catalogue/catalogue';

import { connected, getPublishedProduct } from '../../../../features/connected/server';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = connected() ? await getPublishedProduct(slug) : getProduct(slug);
  if (!item) return new Response('Product unavailable', { status: 404 });
  const text = [
    'SilverMedical', item.publication === 'sample' ? 'Sample purchasing record' : 'Purchasing record', '', item.name,
    'Catalogue SKU: ' + item.sku, 'Department: ' + item.category, 'Pack: ' + item.pack,
    'Variant: ' + item.variant, 'Pack price including tax: ' +
      new Intl.NumberFormat('en-GB',{style:'currency',currency:item.currency ?? 'GBP'}).format(item.price),
    'Buyer access: ' + (item.requiredEntitlement ? 'Approval for this product is required' : item.professional ? 'Verified professional account' : 'General purchase'),
    'Manufacturer reference: ' + (item.manufacturerRef || 'Awaiting supplier record'),
  ].join('\r\n');
  return new Response(text, { headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + item.sku + '.txt"',
    'X-Robots-Tag': 'noindex',
  } });
}
