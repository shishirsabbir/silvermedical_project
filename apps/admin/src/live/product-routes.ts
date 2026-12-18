export const newProductHref = '#catalogue/new';

export function withCatalogueReturn(href: string, list: string) {
  return list && list !== '#catalogue' ? href + '?' + new URLSearchParams({ return: list }) : href;
}

export function editProductHref(sku: string, images = false, list = '') {
  return withCatalogueReturn('#catalogue/edit/' + encodeURIComponent(sku) + (images ? '/images' : ''), list);
}

export function returnToCatalogue(hash = location.hash) {
  const back = new URLSearchParams(hash.split('?')[1]).get('return') ?? '';
  return back.startsWith('#catalogue?') ? back : '#catalogue';
}

export function catalogueReviewHref(sku: string, list: string) {
  const params = new URLSearchParams(list.split('?')[1]);
  params.set('review', sku);
  return '#catalogue?' + params;
}

export function stockRegisterHref(sku: string, returnHref: string) {
  return '#stock?' + new URLSearchParams({ sku, return: returnHref });
}

export function canManageProducts(role: string) {
  return role === 'admin' || role === 'catalogue';
}

type ProductPage = { mode: 'new' } | { mode: 'edit'; sku: string; images: boolean } | { mode: 'invalid' };

export function readProductPage(hash: string): ProductPage | null {
  const route = hash.split('?')[0];
  if (route === newProductHref) return { mode: 'new' };
  if (!route.startsWith('#catalogue/edit/')) return null;
  const match = /^#catalogue\/edit\/([^/]+)(\/images)?$/.exec(route);
  if (match) {
    try {
      return { mode: 'edit', sku: decodeURIComponent(match[1]), images: Boolean(match[2]) };
    } catch {
      // A malformed bookmark must still allow navigation back to the catalogue.
    }
  }
  return { mode: 'invalid' };
}
