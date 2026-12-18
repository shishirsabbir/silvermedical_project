'use client';

import { Button } from '@silver-medical/ui/controls';
import { commerce, money, orderToken } from './client';
import { Notice,useLoad } from './common';
import type { Order } from './types';

type Document = {number:string;type:'receipt'|'credit-note';amount:number;created_at:string;external_ref:string};
function download(order:Order,record:Document) {
  const kind=record.type==='receipt'?'Payment receipt':'Credit note';
  const text=[
    kind,record.number,'Date: '+record.created_at,'Order: '+order.reference,'Customer: '+order.name,
    'Amount: '+money(record.amount,order.currency),'Payment method: '+order.provider,'Transaction reference: '+record.external_ref,
    ...(record.type==='receipt'?order.lines.map(line=>line.sku+' · '+line.name+' × '+line.quantity+' · '+money(line.quantity*line.unitPence,order.currency)):[]),
  ].join('\r\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download=record.number+'.txt';link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function OrderDocuments({order}:{order:Order}) {
  const key=order.id+':'+order.status+':'+order.refundedPence;
  const data=useLoad(()=>commerce<{documents:Document[]}>('/orders/'+encodeURIComponent(order.id)+'/documents','GET',undefined,orderToken(order.id)),key);
  return <section className="order-panel"><h2>Payment documents</h2>
    {data.error?<><Notice text={data.error}/><Button onClick={data.reload}>Retry documents</Button></>:
      data.value?data.value.documents.length?data.value.documents.map(record=><div className="live-row" key={record.number}>
        <div className="live-line-name"><strong>{record.type==='receipt'?'Payment receipt':'Credit note'}</strong><small>{money(record.amount,order.currency)}</small></div>
        <Button size="sm" variant="secondary" onClick={()=>download(order,record)}>{record.type==='receipt'?'Download receipt':'Download credit note'}</Button></div>):
        <p>Payment documents appear after a transaction is recorded.</p>:<p>Loading documents…</p>}
  </section>;
}
