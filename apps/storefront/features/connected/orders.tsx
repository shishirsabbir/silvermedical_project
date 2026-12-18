'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Select, TextInput } from '@silver-medical/ui/controls';
import { useLiveShop } from './session';
import { OrderDocuments } from './documents';
import { commerce, message, money, orderToken, rememberOrder } from './client';
import { LivePage, Notice, QuoteSummary, SessionNotice, useAction, useLoad } from './common';
import type { Order } from './types';

const statusNames: Record<string,string> = {pending:'Awaiting payment',paid:'Paid',paid_hold:'Payment received · Awaiting review',dispatched:'Dispatched',return_requested:'Return requested',
  partially_refunded:'Partially refunded',refunded:'Refunded',cancelled:'Cancelled',expired:'Expired'};
const label = (status:string) => statusNames[status] ?? status;

export function LiveTracking() {
  const router = useRouter(), action = useAction(), shop=useLiveShop()!;
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async () => {
      const {order,accessToken} = await commerce<{order:Order;accessToken:string}>('/orders/track','POST',fields);
      rememberOrder(order.id,accessToken);
      router.push('/orders/'+encodeURIComponent(order.id));
    });
  }
  if (!shop.ready) return <LivePage title="Track an order"><SessionNotice error={shop.sessionError} retry={shop.refresh}/></LivePage>;
  return <LivePage title="Track an order"><form method="post" className="order-panel live-stack" onSubmit={submit}>
    <h2>Find your order</h2><p>Enter the details you used at checkout.</p>
    <TextInput label="Order reference" name="reference" required/>
    <TextInput label="Order email" name="email" type="email" autoComplete="email" required/>
    <TextInput label="Delivery postcode" name="postcode" autoComplete="postal-code" required/>
    <Notice text={action.error}/><Button type="submit" loading={action.busy}>Find order</Button>
  </form></LivePage>;
}

export function OrderHistory({userId}: {userId:string}) {
  const data = useLoad(() => commerce<{orders:Order[]}>('/account/orders'),userId);
  return <section className="order-panel live-stack"><h2>Your orders</h2>
    {data.error ? <><Notice text={data.error}/><Button onClick={data.reload}>Retry</Button></> :
      !data.value ? <p>Loading orders…</p> : !data.value.orders.length ? <p>You have no orders on this account.</p> :
      data.value.orders.map(order=><div className="live-row" key={order.id}><div className="live-line-name">
        <Link href={'/orders/'+encodeURIComponent(order.id)}>{order.reference}</Link><small>{label(order.status)}</small></div>
        <strong>{money(order.totalPence,order.currency)}</strong></div>)}
  </section>;
}

export function LiveOrder({id,paymentReturn}: {id:string;paymentReturn:boolean}) {
  const route = '/orders/'+encodeURIComponent(id);
  const data = useLoad<{order:Order;paymentError?:string}>(async () => {
    const result = await commerce<{order:Order}>(route,'GET',undefined,orderToken(id));
    if (paymentReturn && result.order.status==='pending' && result.order.provider!=='local') {
      try {return await commerce<{order:Order}>(route+'/payment/confirm','POST',{},orderToken(id));}
      catch(error) {return {...result,paymentError:message(error)};}
    }
    return result;
  },id+':'+paymentReturn);
  return <LivePage title="Order details">{data.value ? <OrderDetails order={data.value.order} paymentError={data.value.paymentError} reload={data.reload}/> :
    data.error ? <section className="order-panel live-stack"><Notice text={data.error}/><div className="live-links">
      <Button onClick={data.reload}>Retry</Button><Link href="/track">Find your order</Link></div></section> : <p>Loading order…</p>}</LivePage>;
}

function OrderDetails({order,paymentError,reload}: {order:Order;paymentError?:string;reload:()=>void}) {
  const action=useAction();
  const [outcome,setOutcome]=useState('approved');
  const route='/orders/'+encodeURIComponent(order.id);
  async function pay() {
    const local=order.provider==='local';
    const result=await commerce<{order:Order;approvalUrl?:string}>(route+'/payment','POST',local?{outcome}:{},orderToken(order.id));
    if (result.approvalUrl) {
      const destination=new URL(result.approvalUrl);
      const allowed: Record<string,string[]>={paypal:['paypal.com'],revolut:['revolut.com','revolut.me','revolut.pay']};
      if (destination.protocol!=='https:' || !allowed[order.provider]?.some(host=>destination.hostname===host || destination.hostname.endsWith('.'+host)))
        throw new Error('The payment provider returned an invalid payment link.');
      window.location.assign(destination.href);
    } else reload();
  }
  function requestReturn(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason=new FormData(event.currentTarget).get('reason');
    void action.run(async()=>{await commerce(route+'/return','POST',{reason},orderToken(order.id));reload();});
  }
  return <div className="order-columns"><section className="order-flow live-stack">
    <div className="order-panel live-stack"><h2>{order.reference}</h2><strong role="status">{label(order.status)}</strong>
      <p>{new Intl.DateTimeFormat('en-GB',{dateStyle:'long'}).format(new Date(order.createdAt))}</p>
      <ul className="live-lines">{order.lines.map(line=><li key={line.sku}><span>{line.name} × {line.quantity}<small> · {line.pack}</small></span><strong>{money(line.unitPence*line.quantity,order.currency)}</strong></li>)}</ul>
      <QuoteSummary quote={order}/>{order.refundedPence>0 && <p>Refunded <strong>{money(order.refundedPence,order.currency)}</strong></p>}</div>
    <div className="order-panel"><h2>Delivery</h2><p>{order.name}<br/>{order.address}<br/>{order.postcode} · {order.territory}</p>
      <p>{order.delivery==='express'?'Express':'Standard'} delivery</p>
      {order.shipments?.length ? order.shipments.map(s=><div className="live-row" key={s.id}><div><strong>{s.carrier} · {s.tracking}</strong>
        <ul>{s.lines.map(line=><li key={line.sku}>{line.sku} × {line.quantity}</li>)}</ul></div></div>) :
        <>{order.carrier && <p>Carrier · {order.carrier}</p>}{order.tracking && <p>Tracking reference · {order.tracking}</p>}</>}</div>
    {!['pending','cancelled','expired'].includes(order.status) && <OrderDocuments order={order}/>}
  </section><aside className="order-summary live-stack"><h2>{order.status==='pending'?'Payment':'Order updates'}</h2>
    {order.status==='pending' && <>{order.provider==='local' ? <><p>Choose an outcome for this development payment.</p>
      <Select label="Test payment outcome" value={outcome} onChange={event=>setOutcome(event.target.value)}
        options={[{value:'approved',label:'Approve payment'},{value:'declined',label:'Decline payment'},{value:'cancelled',label:'Cancel payment'}]}/></> :
      <p>Continue to {order.provider==='paypal'?'PayPal':'Revolut'} to authorise your payment.</p>}
      <Button loading={action.busy} onClick={()=>void action.run(pay)}>{order.provider==='local'?'Submit development payment':'Continue to payment'} · {money(order.totalPence,order.currency)}</Button></>}
    {order.returnsPolicy && <details><summary>Returns policy</summary>{order.returnsPolicy.days !== null && <p>Published return window {order.returnsPolicy.days} days</p>}<p>{order.returnsPolicy.instructions}</p></details>}
    {(order.status==='dispatched' || (order.status==='partially_refunded' && order.tracking && !order.returnReason)) && <form className="live-stack" onSubmit={requestReturn}>
      <TextInput label="Reason for return" name="reason" required maxLength={350}/><Button type="submit" loading={action.busy}>Request a return</Button></form>}
    {order.returnReason && <p>Return reason · {order.returnReason}</p>}
    {order.status==='paid' && <p>Your payment is confirmed. Dispatch details will appear here.</p>}
    <Notice text={action.error || paymentError || ''}/><Button variant="secondary" onClick={reload}>Refresh order</Button>
    <div className="live-links"><Link href="/account">Your account</Link><Link href="/track">Track another order</Link></div>
  </aside></div>;
}
