'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@silver-medical/ui/controls';
import { JourneyPage } from '../shop/journey-ui';
import { message, money } from './client';
import type { Quote } from './types';
import './customer.css';

export function LivePage({title,children}: {title:string;children:ReactNode}) {
  return <JourneyPage title={title} label={title}>{children}</JourneyPage>;
}
export function Notice({text}: {text:string}) { return text ? <p role="alert" className="order-error">{text}</p> : null; }

export function useAction() {
  const [busy,setBusy] = useState(false), [error,setError] = useState('');
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  return {busy,error,run};
}

export function SessionNotice({error,retry}: {error:string;retry:()=>Promise<void>}) {
  return error ? <div className="order-panel"><Notice text={error}/><Button variant="secondary" onClick={retry}>Reconnect</Button></div> :
    <p role="status">Loading your session…</p>;
}

export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state,setState] = useState<{key:string; value?:T; error?:string}>({key:''});
  const [revision,setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    load().then(value => { if (active) setState({key,value}); }).catch(err => { if (active) setState({key,error:message(err)}); });
    return () => { active = false; };
    // The caller's key identifies the request, including the signed-in customer when applicable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,revision]);
  return {value:state.key === key ? state.value : undefined,error:state.key === key ? state.error ?? '' : '',reload:()=>{setState({key:''});setRevision(n=>n+1);}};
}

export function QuoteSummary({quote}: {quote:Quote}) {
  return <dl className="live-summary">
    <div><dt>Items including tax</dt><dd>{money(quote.subtotalPence,quote.currency)}</dd></div>
    <div><dt>Delivery</dt><dd>{money(quote.shippingPence,quote.currency)}</dd></div>
    <div><dt>Included tax</dt><dd>{money(quote.taxPence,quote.currency)}</dd></div>
    <div><dt>Total</dt><dd>{money(quote.totalPence,quote.currency)}</dd></div>
  </dl>;
}
