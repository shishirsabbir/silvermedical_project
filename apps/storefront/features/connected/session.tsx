'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { commerce, message } from './client';
import type { Customer } from './types';
import type { OpenMarket } from '@silver-medical/contracts';

type Bag = { cart: Record<string,number>; saved: string[] };
const empty = (): Bag => ({ cart: {}, saved: [] });
const prefix = 'silver.connected.bag.';
function readBag(key: string): Bag {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    const valid = (sku: string) => /^[a-zA-Z0-9._-]{1,80}$/.test(sku) && !Object.hasOwn(Object.prototype,sku);
    const cart = Object.fromEntries(Object.entries(data.cart ?? {}).filter(([sku,q]) => valid(sku) && Number.isSafeInteger(q) && Number(q) > 0));
    const saved = Array.isArray(data.saved) ? data.saved.filter((sku: unknown) => typeof sku === 'string' && valid(sku)) : [];
    return { cart: cart as Record<string,number>, saved };
  } catch { return empty(); }
}

type LiveShop = Bag & {
  ready: boolean; user: Customer | null; sessionError: string; territory:string; markets: OpenMarket[];
  refresh: () => Promise<void>; addItem: (sku: string,quantity: number,max: number) => boolean;
  setQuantity: (sku: string,quantity: number) => void; toggleSaved: (sku: string) => void;
  removeOrdered: (lines: {sku:string;quantity:number}[]) => void;
};
const Context = createContext<LiveShop | null>(null);
export const useLiveShop = () => useContext(Context);

export function ConnectedSession({children,territory,markets}: {children: ReactNode;territory:string;markets:OpenMarket[]}) {
  const [user,setUser] = useState<Customer | null>(null);
  const [ready,setReady] = useState(false);
  const [sessionError,setError] = useState('');
  const [bag,setBag] = useState<Bag>(empty);
  const current = useRef(empty());
  const key = useRef('');
  const version = useRef(0);
  const persist = useCallback((next: Bag) => {
    current.current = next; setBag(next);
    try { localStorage.setItem(key.current,JSON.stringify(next)); } catch { /* A session can use memory. */ }
  },[]);
  const refresh = useCallback(async () => {
    const n = ++version.current;
    try {
      const result = await commerce<{user:Customer|null}>('/account/session');
      if (n !== version.current) return;
      const nextKey = prefix + (result.user?.id ?? 'guest');
      if (key.current !== nextKey) {
        let next = readBag(nextKey);
        if (key.current === prefix + 'guest' && result.user) {
          const guest = current.current;
          const cart = { ...next.cart };
          for (const [sku,q] of Object.entries(guest.cart)) cart[sku] = Math.min(999,(cart[sku] ?? 0) + q);
          next = {cart, saved:[...new Set([...next.saved,...guest.saved])]};
          try { localStorage.removeItem(key.current); } catch { /* Memory only. */ }
        }
        key.current = nextKey; persist(next);
      }
      setUser(result.user); setError(''); setReady(true);
    } catch (error) {
      if (n === version.current) { setReady(false); setError(message(error)); }
    }
  },[persist]);
  useEffect(() => {
    void refresh();
    function storage(event: StorageEvent) {
      if (event.key === key.current || event.key === null) { current.current = readBag(key.current); setBag(current.current); }
    }
    function active() {if(document.visibilityState==='visible') void refresh();}
    document.addEventListener('visibilitychange',active);
    window.addEventListener('storage',storage);
    return () => { ++version.current; window.removeEventListener('storage',storage);document.removeEventListener('visibilitychange',active); };
  },[refresh]);
  function setQuantity(sku: string,quantity: number) {
    if (!ready || !Number.isSafeInteger(quantity) || quantity < 0) return;
    const cart = {...current.current.cart};
    if (quantity) cart[sku] = quantity; else delete cart[sku];
    persist({...current.current,cart});
  }
  function addItem(sku:string, quantity:number,max:number) {
    const total = (current.current.cart[sku] ?? 0) + quantity;
    if (!ready || !Number.isInteger(quantity) || quantity < 1 || total > max) return false;
    setQuantity(sku,total); return true;
  }
  function toggleSaved(sku:string) {
    if (!ready) return;
    const saved = current.current.saved;
    persist({...current.current, saved:saved.includes(sku) ? saved.filter(id => id !== sku) : [...saved,sku]});
  }
  function removeOrdered(lines:{sku:string;quantity:number}[]) {
    const cart = {...current.current.cart};
    for (const {sku,quantity} of lines) { cart[sku] = (cart[sku] ?? 0) - quantity; if (cart[sku] <= 0) delete cart[sku]; }
    persist({...current.current,cart});
  }
  return <Context.Provider value={{...bag,ready,user,territory,markets,sessionError,refresh,addItem,setQuantity,toggleSaved,removeOrdered}}>{children}</Context.Provider>;
}
