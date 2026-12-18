'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Heart, ImageOff, MinusCircle, Plus, ZoomIn } from 'lucide-react';
import { ProductCard, ProductListItem } from '@silver-medical/ui/commerce';
import { Button, QuantityControl } from '@silver-medical/ui/controls';
import { Dialog, useToast } from '@silver-medical/ui/overlays';
import { mediaSrcSet } from '@silver-medical/contracts/media-project';
import { useOptionalShop } from '../shop/shop-provider';
import { useLiveShop } from '../connected/session';
import type { CatalogueProduct } from './catalogue';

function useProductActions(product: CatalogueProduct) {
  const preview = useOptionalShop();
  const live = useLiveShop();
  const shop = live ?? preview!;
  const { toast } = useToast();
  const stock = preview?.ready ? preview.stockFor(product.id) : product.stock;
  const remaining = Math.max(0, stock - (shop.cart[product.id] ?? 0));
  const restricted = (product.professional && !(live ? live.user?.professionalStatus === 'approved' : preview?.professionalApproved))
    || Boolean(live && product.requiredEntitlement && !live.user?.entitlements.includes(product.requiredEntitlement));
  const saved = shop.saved.includes(product.id);
  function add(quantity: number) {
    if (live ? live.addItem(product.sku, quantity, stock) : preview!.addItem(product.id, quantity)) {
      toast({ title: 'Added to basket', description: product.name + ' · ' + product.pack, tone: 'success' });
    } else {
      toast({ title: 'Basket could not be updated', description: 'Check the available quantity and your purchase access.', tone: 'error' });
    }
  }
  function save() {
    shop.toggleSaved(product.id);
    toast({ title: saved ? 'Removed from saved items' : 'Saved for later', description: product.name });
  }
  return { stock, remaining, restricted, saved, add, save, ready: shop.ready };
}

export function CatalogueCard({ product, list = false }: { product: CatalogueProduct; list?: boolean }) {
  const { stock, remaining, restricted, saved, add, save, ready } = useProductActions(product);
  const Card = list ? ProductListItem : ProductCard;
  const availability = stock === 0 ? 'Out of stock' : 'In stock';
  const minimum = product.buying?.minimumPacks ?? 1;
  return <Card product={product} productHref={'/products/' + product.slug} saved={saved} priceCaption={product.publication === 'sample' ? 'Sample price' : 'Per pack, VAT inclusive'}
    availability={product.professional ? availability + ' · Professional only' : availability}
    disabledSave={!ready} disabledAdd={!ready || remaining < minimum || restricted} onSave={save} onAdd={() => add(minimum)} />;
}

export function PurchasePanel({ product }: { product: CatalogueProduct }) {
  const { stock, remaining, restricted, saved, add, save, ready } = useProductActions(product);
  const minimum = product.buying?.minimumPacks ?? 1;
  const multiple = product.buying?.orderMultiple ?? 1;
  const [quantity, setQuantity] = useState(minimum / multiple);
  const remainingGroups = Math.floor(remaining / multiple);
  const chosen = Math.min(quantity, Math.max(minimum / multiple, remainingGroups));
  const canBuy = ready && !restricted && remaining >= minimum;
  return <div className="cat-purchase">
    <div className="cat-stock">
      {stock > 0 ? <Check size={16} aria-hidden="true" /> : <MinusCircle size={16} aria-hidden="true" />}
      <span>{stock > 0 ? 'In stock · ' + stock + ' packs available' : 'Out of stock'}</span>
    </div>
    {(product.professional || product.requiredEntitlement) && <p className="cat-access">Professional access {restricted ? 'required.' : 'approved.'}
      {restricted && <> <Link href="/account?view=professional">View application</Link></>}</p>}
    <div className="cat-purchase-row">
      <QuantityControl label={multiple===1?'packs':'groups of '+multiple+' packs'} value={chosen} onValueChange={setQuantity}
        min={minimum / multiple} max={Math.max(minimum / multiple,remainingGroups)} disabled={!canBuy} />
      <Button size="lg" onClick={() => add(chosen * multiple)} disabled={!canBuy}>
        <Plus size={18} aria-hidden="true" />Add to basket
      </Button>
    </div>
    {ready && stock > 0 && remaining === 0 && <p className="cat-note">All available packs are in your basket.</p>}
    <div className="cat-purchase-links">
      <Button variant="ghost" size="sm" aria-pressed={saved} disabled={!ready} onClick={save}>
        <Heart size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />{saved ? 'Saved' : 'Save for later'}
      </Button>
      <Link href="/cart">View basket</Link>
    </div>
  </div>;
}

export function ProductPhoto({ product }: { product: CatalogueProduct }) {
  const [selection, setSelection] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [fallback, setFallback] = useState<string>();
  const photos: NonNullable<CatalogueProduct['images']> = product.images?.length ? product.images : product.image
    ? [{ id: product.sku, url: product.image, thumbUrl: product.thumbnail ?? product.image, primary: true }]
    : [];
  const index = Math.max(0, photos.findIndex(photo => photo.id === selection));
  const selected = photos[index];
  const candidates = selected && fallback !== selected.url
    ? mediaSrcSet(selected.sizes) ?? (selected.id === product.sku ? product.imageSrcSet : undefined) : undefined;
  const title = [product.name, product.variant].filter(Boolean).join(', ');
  const alt = photos.length > 1 ? title + ' · Photo ' + (index + 1) + ' of ' + photos.length : title;
  return <figure className="cat-product-photo" aria-label="Product photos">
    <div className="cat-photo-stage">
      {selected && failed !== selected.url ? <>
        <img src={selected.url} srcSet={candidates} sizes={candidates ? '(max-width: 48rem) 94vw, 48vw' : undefined}
          alt={alt} width={selected.width ?? 512} height={selected.height ?? 512} decoding="async"
          fetchPriority="high" onError={() => candidates ? setFallback(selected.url) : setFailed(selected.url)} />
        <Dialog title={product.name} description={product.pack} trigger={
          <Button size="sm" variant="secondary" className="cat-zoom"><ZoomIn size={16} aria-hidden="true" />Enlarge</Button>
        }>
          <img className="cat-full-photo" src={selected.url} alt={alt} width={selected.width ?? 1280} height={selected.height ?? 1280} />
        </Dialog>
      </> : <div className="cat-photo-empty"><ImageOff size={26} strokeWidth={1.4} aria-hidden />Image unavailable</div>}
    </div>
    {photos.length > 1 && <div className="cat-thumbs" role="group" aria-label="Choose a product photo">
      {photos.map((photo, i) => <button key={photo.id} type="button" aria-pressed={index === i}
        aria-label={'Show photo ' + (i + 1) + ' of ' + photos.length}
        onClick={() => { setSelection(photo.id); setFailed(undefined); setFallback(undefined); }}>
        <img src={photo.thumbUrl} alt="" width={60} height={60} loading="lazy" />
      </button>)}
    </div>}
    {index === 0 && product.productData?.photoCredit && <figcaption className="cat-photo-credit">
      <a href={product.productData.photoCredit.sourceUrl}>{product.productData.photoCredit.label}</a>
      {' · '}<a href={product.productData.photoCredit.licenseUrl}>{product.productData.photoCredit.license}</a>
    </figcaption>}
  </figure>;
}
