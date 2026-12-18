'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Select, TextInput } from '@silver-medical/ui/controls';
import { ShopLinkButton } from '../shop/journey-ui';
import { useLiveShop } from './session';
import { commerce, loadProduct, money, rememberOrder } from './client';
import { LivePage, Notice, QuoteSummary, SessionNotice, useAction, useLoad } from './common';
import type { CheckoutQuote } from '@silver-medical/contracts';
import type { Customer, DeliveryAddress, Order } from './types';

const methodLabel: Record<string,string> = {local:'Development payment',paypal:'PayPal',revolut:'Revolut'};
type DeliveryOptions = {territory:string;options:{service:'standard'|'express'}[]};
const serviceLabels = {standard:'Standard',express:'Express'};
type Details = DeliveryAddress & { email:string;delivery:string;provider:string };

export function LiveCheckout() {
  const shop = useLiveShop()!;
  return <LivePage title="Checkout">{!shop.ready ? <SessionNotice error={shop.sessionError} retry={shop.refresh}/> :
    !Object.keys(shop.cart).length ? <section className="order-panel"><h2>Your basket is empty</h2><ShopLinkButton href="/shop">Browse products</ShopLinkButton></section> :
    !shop.markets.length ? <p>Checkout is currently unavailable.</p> :
      <CheckoutForm key={shop.user?.id??'guest'} user={shop.user}/>}</LivePage>;
}

function CheckoutForm({user}: {user:Customer|null}) {
  const shop = useLiveShop()!,router=useRouter(), action=useAction();
  const addressOptions = user?.addresses.filter(address=>shop.markets.some(market=>market.territory===address.territory)) ?? [];
  const [details,setDetails]=useState<Details>({...(addressOptions[0] ?? {name:user?.name??'',address:'',postcode:'',territory:shop.territory}),
    email:user?.email??'',delivery:'',provider:''});
  const [review,setReview]=useState<{stamp:string;quote:CheckoutQuote;idempotencyKey:string}|null>(null);
  useEffect(()=>{
    if (!review) return;
    const delay=new Date(review.quote.expiresAt).getTime()-Date.now();
    const timer=window.setTimeout(()=>setReview(null),Math.max(0,delay));
    return ()=>window.clearTimeout(timer);
  },[review]);
  const lines=Object.entries(shop.cart).sort(([a],[b])=>a.localeCompare(b)).map(([sku,quantity])=>({sku,quantity}));
  const skus=lines.map(line=>line.sku);
  const records=useLoad(()=>Promise.all(skus.map(sku=>loadProduct(sku,details.territory))),JSON.stringify([skus,details.territory]));
  const deliveryOptions=useLoad(()=>commerce<DeliveryOptions>('/delivery/options?territory='+encodeURIComponent(details.territory)),details.territory);
  const methods=useLoad(()=>commerce<{methods:string[]}>('/checkout/methods?territory='+encodeURIComponent(details.territory)),details.territory);
  const services=(deliveryOptions.value?.options ?? []).filter(option =>
    records.value?.every(product=>product && (product.deliveryServices?.includes(option.service) ?? true)));
  const delivery=services.find(option=>option.service===details.delivery)?.service ?? services[0]?.service;
  const eligible=(methods.value?.methods ?? []).filter(method=>records.value?.every(p=>p && p.providers.includes(method) && (!p.sample || method==='local')));
  const provider=eligible.includes(details.provider)?details.provider:eligible[0];
  const stamp=JSON.stringify([user?.id??'',lines,{...details,delivery,provider}]);
  function change(key:keyof Details,value:string) {setDetails(prev=>({...prev,[key]:value}));setReview(null);}
  const active=review?.stamp === stamp ? review : null;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!provider || !delivery) return;
    void action.run(async()=>{
      if (!active) {
        const {quote}=await commerce<{quote:CheckoutQuote}>('/checkout/quote','POST',{lines,territory:details.territory,postcode:details.postcode,delivery,provider});
        const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stamp+':'+quote.totalPence));
        const fingerprint = Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
        const storageKey='silver.checkout.'+fingerprint;
        let key=crypto.randomUUID() as string;
        try { key=sessionStorage.getItem(storageKey)??key;sessionStorage.setItem(storageKey,key); } catch { /* In-memory retry until navigation. */ }
        setReview({stamp,quote,idempotencyKey:key});return;
      }
      const result=await commerce<{order:Order;accessToken?:string}>('/orders','POST',{...details,delivery,provider,lines,expectedTotalPence:active.quote.totalPence,quoteToken:active.quote.token,idempotencyKey:active.idempotencyKey});
      if (!user) rememberOrder(result.order.id,result.accessToken);
      // A subsequent deliberate order with identical contents must get a new key.
      try { for (const key of Object.keys(sessionStorage)) if (key.startsWith('silver.checkout.') && sessionStorage.getItem(key)===active.idempotencyKey) sessionStorage.removeItem(key); } catch { /* Optional storage. */ }
      shop.removeOrdered(lines);
      router.push('/orders/'+encodeURIComponent(result.order.id));
    });
  }
  return <form className="order-columns" onSubmit={submit}><section className="order-flow order-form">
    <h2>Delivery details</h2>
    {!user && <p>Continue as a guest or <Link href="/account?next=/checkout">sign in</Link>.</p>}
    {addressOptions.length > 0 && <Select label="Saved address" defaultValue="0" options={addressOptions.map((a,i)=>({value:String(i),label:a.address+', '+a.postcode}))} onChange={e=>{const a=addressOptions[Number(e.target.value)];if(a){setDetails(d=>({...d,...a}));setReview(null);}}}/>}
    <TextInput label="Full name" autoComplete="name" required maxLength={100} value={details.name} onChange={e=>change('name',e.target.value)}/>
    <TextInput label="Order email" type="email" autoComplete="email" required maxLength={254} value={details.email} onChange={e=>change('email',e.target.value)}/>
    <TextInput label="Delivery address" autoComplete="street-address" required maxLength={240} value={details.address} onChange={e=>change('address',e.target.value)}/>
    <div className="live-form-row"><TextInput label="Postcode" autoComplete="postal-code" required value={details.postcode} onChange={e=>change('postcode',e.target.value)}/>
      <Select label="Delivery territory" value={details.territory} onChange={e=>change('territory',e.target.value)} options={shop.markets.map(({territory,name})=>({value:territory,label:name}))}/></div>
    {services.length>0 ? <Select label="Delivery service" value={delivery} onChange={e=>change('delivery',e.target.value)} options={services.map(({service})=>({value:service,label:serviceLabels[service]}))}/> :
      deliveryOptions.error ? <><Notice text={deliveryOptions.error}/><Button variant="secondary" onClick={deliveryOptions.reload}>Retry delivery services</Button></> :
      !records.error && <p role="status">{deliveryOptions.value && records.value
        ? 'No delivery service covers all items for this destination.'
        : 'Checking delivery services…'}</p>}
    {eligible.length>0 ? <Select label="Payment method" value={provider} onChange={e=>change('provider',e.target.value)} options={eligible.map(value=>({value,label:methodLabel[value]??value}))}/> :
      methods.error || records.error ? <><Notice text={methods.error || records.error}/><Button variant="secondary" onClick={()=>{methods.reload();records.reload();}}>Retry payment methods</Button></> :
      <p role="status">{methods.value && records.value ? 'No payment method covers all items for this delivery territory.' : 'Checking payment methods for your items…'}</p>}
    {provider==='local' && <p>Development payments simulate success, decline and cancellation. No money is collected.</p>}
  </section><aside className="order-summary live-stack"><h2>Review order</h2>
    {active ? <><ul className="live-lines">{active.quote.lines.map(line=><li key={line.sku}><span>{line.name} × {line.quantity}</span><span>{money(line.quantity*line.unitPence,active.quote.currency)}</span></li>)}</ul><QuoteSummary quote={active.quote}/><p>Quote valid until <time dateTime={active.quote.expiresAt}>{new Date(active.quote.expiresAt).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</time>.</p></> :
      <p>Choose the delivery territory and service to see the delivery charge, included tax and order total.</p>}
    <Notice text={action.error}/><Button type="submit" loading={action.busy} disabled={!provider || !delivery}>{active?'Create order and continue to payment':'Calculate total'}</Button>
    {active?.quote.returnsPolicy && <details><summary>Returns policy</summary>{active.quote.returnsPolicy.days !== null && <p>Published return window {active.quote.returnsPolicy.days} days</p>}<p>{active.quote.returnsPolicy.instructions}</p></details>}
    {active && <Button variant="ghost" onClick={()=>setReview(null)}>Refresh quote</Button>}
    <Link href="/cart">Back to basket</Link>
  </aside></form>;
}
