'use client';

import Link from 'next/link';
import { Button, QuantityControl } from '@silver-medical/ui/controls';
import { EmptyBag, ShopLinkButton } from '../shop/journey-ui';
import { useLiveShop } from './session';
import { loadProduct,money } from './client';
import { LivePage, Notice, SessionNotice, useLoad } from './common';
import type { ProductRow } from './types';

export function LiveBasket({savedOnly=false}: {savedOnly?:boolean}) {
  const shop = useLiveShop()!;
  const skus = savedOnly ? shop.saved : Object.keys(shop.cart);
  const data = useLoad(() => Promise.all(skus.map(sku=>loadProduct(sku,shop.territory))),JSON.stringify([shop.territory,skus]));
  const restricted = (p:ProductRow) => (p.professional && shop.user?.professionalStatus !== 'approved') || Boolean(p.requiredEntitlement && !shop.user?.entitlements.includes(p.requiredEntitlement));
  const blocked = !data.value || data.value.some((p,i) => !p || p.stock < shop.cart[skus[i]] || restricted(p));
  return <LivePage title={savedOnly ? 'Saved products' : 'Your basket'}>
    {!shop.ready ? <SessionNotice error={shop.sessionError} retry={shop.refresh}/> : !skus.length ? <EmptyBag saved={savedOnly}/> :
    <div className="order-columns"><section className="order-panel">
      <h2>{savedOnly ? 'Your shortlist' : 'Your selection'}</h2>
      {data.error && <><Notice text={data.error}/><Button onClick={data.reload}>Retry</Button></>}
      {data.value?.map((item,i) => {
        const sku = skus[i],quantity=shop.cart[sku] ?? 0;
        return <div className="live-row" key={sku}>
          <div className="live-line-name">{item ? <Link href={'/products/'+item.slug}>{item.name}</Link> : <strong>Unavailable item</strong>}
            <small>{sku} {item && '· ' + item.pack}</small>
            {item && <strong>{money(item.pricePence,item.currency)}</strong>}
            {item && quantity > item.stock && <small>Available quantity: {item.stock}</small>}
            {item && restricted(item) && <Link href="/account?view=professional">Professional approval required</Link>}
          </div>
          <div className="live-links">{savedOnly ? item && <Button size="sm" disabled={quantity >= item.stock || restricted(item)} onClick={() => shop.addItem(sku,1,item.stock)}>Add to basket</Button> :
            item && <QuantityControl label={'Quantity of '+item.name} value={quantity} min={1} max={Math.max(quantity,item.stock,1)} onValueChange={n => shop.setQuantity(sku,n)}/>}
            <Button size="sm" variant="ghost" onClick={()=>savedOnly?shop.toggleSaved(sku):shop.setQuantity(sku,0)}>Remove</Button></div>
        </div>;
      })}
      <Link className="order-textlink" href="/shop">Continue shopping</Link>
    </section>{!savedOnly && <aside className="order-summary live-stack"><h2>Order summary</h2>
      {data.value && <p>Items including tax <strong>{money(data.value.reduce((s,p,i)=>s+(p?.pricePence??0)*shop.cart[skus[i]],0),shop.markets.find(market=>market.territory===shop.territory)?.currency)}</strong></p>}
      <p>Delivery and the final total are calculated at checkout.</p>
      {blocked ? <p role="status">{data.value ? 'Update unavailable or restricted items to continue.' : 'Checking availability…'}</p> : <ShopLinkButton href="/checkout">Continue to checkout</ShopLinkButton>}</aside>}</div>}
  </LivePage>;
}
