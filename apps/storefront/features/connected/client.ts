'use client';

import type { ProductRow } from './types';

export async function commerce<T>(path: string, method = 'GET', data?: unknown, token?: string): Promise<T> {
  const headers = new Headers();
  if (method !== 'GET') headers.set('content-type', 'application/json');
  if (token) headers.set('x-order-token',token);
  const response = await fetch('/api/v1' + path, { method, headers, cache: 'no-store', credentials: 'same-origin',
    body: method === 'GET' ? undefined : JSON.stringify(data ?? {}) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'The request could not be completed.');
  return result;
}

export async function loadProduct(sku:string,territory:string) {
  const response=await fetch('/api/v1/catalog/products/'+encodeURIComponent(sku)+'?territory='+encodeURIComponent(territory),{cache:'no-store'});
  if (response.status===404) return null;
  if (!response.ok) throw new Error('Product availability could not be checked.');
  return await response.json() as ProductRow;
}

export { formatMoney as money } from '@silver-medical/contracts/money';
export const message = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.';

const guestTokens = new Map<string,string>();
export function rememberOrder(id: string, token: string | undefined) {
  if (!token) return;
  guestTokens.set(id,token);
  try { sessionStorage.setItem('silver.order.' + id,token); } catch { /* Memory covers the current tab navigation. */ }
}
export function clearOrderAccess() {
  guestTokens.clear();
  try { for (const key of Object.keys(sessionStorage)) if (key.startsWith('silver.order.') || key.startsWith('silver.checkout.')) sessionStorage.removeItem(key); } catch { /* Optional storage. */ }
}
export function orderToken(id: string) {
  try { return guestTokens.get(id) ?? sessionStorage.getItem('silver.order.' + id) ?? undefined; } catch { return guestTokens.get(id); }
}
