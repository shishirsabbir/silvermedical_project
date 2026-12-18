import { useState } from 'react';
import { Boxes, ImagePlus } from 'lucide-react';
import type { StaffProduct } from '@silver-medical/contracts';
import { LoadState, SearchBox } from './kit';
import { useResource } from './api';

const fixturePhotos = import.meta.glob<string>('../../../storefront/public/images/catalogue/*.webp', {
  eager: true, import: 'default', query: '?url',
});

export function staffThumbnail(item: StaffProduct, canViewFiles: boolean) {
  if (item.image?.startsWith('/images/catalogue/')) return fixturePhotos['../../../storefront/public' + item.image];
  const match = /^\/api\/v1\/media\/([a-zA-Z0-9-]+)(?:\?.*)?$/.exec(item.image || '');
  if (!match) return undefined;
  if (canViewFiles) return '/api/v1/admin/media/' + match[1] + '/content?size=thumb';
  if (item.status === 'approved') {
    const query = new URLSearchParams({size: 'thumb', territory: item.territories[0] || 'GB'});
    return '/api/v1/media/' + match[1] + '?' + query;
  }
}

export function ProductUploadPicker({ hrefForSku }: { hrefForSku: (sku: string) => string }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const limit = 24;
  const params = new URLSearchParams({ q: query, limit: String(limit), offset: String(page * limit) });
  const source = useResource<{ items: StaffProduct[]; total: number }>('/admin/products?' + params);
  return (
    <div className="live-stack">
      <SearchBox label="Find a product by name or SKU" placeholder="Search name or SKU" value={query}
        onChange={value => { setQuery(value); setPage(0); }} />
      {source.data ? <>
        {source.data.total === 0 && <p className="empty">No matching products.</p>}
        <div className="product-image-index">
          {source.data.items.map(item => {
            const photo = staffThumbnail(item, true);
            return <a key={item.sku} className="image-index-card" href={hrefForSku(item.sku)}>
              <div className="image-index-photo">
                {photo ? <img src={photo} alt="" loading="lazy" /> : <Boxes size={34} aria-hidden="true" />}
              </div>
              <div className="image-index-copy"><small>{item.sku}</small><strong>{item.name}</strong>
                <span><ImagePlus size={15} aria-hidden="true" />Choose product</span>
              </div>
            </a>;
          })}
        </div>
        {source.data.total > limit && <div className="pager">
          <span>Page {page + 1} of {Math.ceil(source.data.total / limit)}</span>
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button disabled={(page + 1) * limit >= source.data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </> : <LoadState error={source.error} retry={source.reload} />}
    </div>
  );
}
