import type { MetadataRoute } from 'next';
import { guides } from '../features/home/guides';

// Public editorial URLs only. Sample SKUs, accounts and transaction links are excluded.
import { connected, products } from '../features/connected/server';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const urls: string[] = [];
  if (connected()) {
    for (let offset = 0; ; offset += 250) {
      const page = await products(new URLSearchParams({limit:'250',territory:'GB',offset:String(offset)}));
      urls.push(...page.items.filter(row => row.publication === 'approved').map(row => '/products/' + encodeURIComponent(row.slug)));
      if (offset + page.items.length >= page.total || !page.items.length) break;
    }
  }
  return ['/', '/departments', '/journal', ...guides.map(g => '/journal/' + g.id), ...urls]
    .map(path => ({ url: new URL(path, 'https://silvermedical.co.uk').href }));
}

