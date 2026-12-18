import { useEffect, useState } from 'react';

export const prefix = '/api/v1';
const requestReferences = new Map<string, string>();
export function requestReference(message: string) {
  return requestReferences.get(location.hash + '\n' + message);
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(prefix + path, {
    ...options,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 401 && path.startsWith('/admin/') && !path.includes('/auth/')) {
      window.dispatchEvent(new Event('staff-session-ended'));
    }
    const detail = body?.message ||
        body?.error?.message ||
        (typeof body?.error === 'string' ? body.error : '') ||
        '';
    const message = /^Route .* not found$/i.test(detail) ? 'This part of WorkSpace could not be reached.'
      : detail || (response.status >= 500 ? 'WorkSpace could not complete this request.' : `Request failed (${response.status}).`);
    const reference = response.headers.get('X-Request-Id');
    if (reference) {
      if (requestReferences.size >= 20) requestReferences.delete(requestReferences.keys().next().value!);
      requestReferences.set(location.hash + '\n' + message, reference);
    }
    throw new ApiError(response.status, message);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export function save<T>(path: string, body: unknown, method = 'POST') {
  return api<T>(path, { method, body: JSON.stringify(body) });
}

// Retain an uncertain operation across a page refresh. Only a digest and a random
// request key go into tab storage, including for a refund with a private reason.
export async function saveIntent<T extends { pending?: boolean }>(
  path: string,
  payload: unknown,
): Promise<T> {
  const body = JSON.stringify(payload);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path + '\n' + body));
  const slot =
    'sm-request:' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const key = sessionStorage.getItem(slot) || crypto.randomUUID();
  sessionStorage.setItem(slot, key);
  const result = await api<T>(path, { method: 'POST', headers: { 'Idempotency-Key': key }, body });
  if (!result.pending) sessionStorage.removeItem(slot);
  return result;
}

export function useResource<T>(path: string, keepOnError = false) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>({ path: '' });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, data });
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setResult(previous => ({
          path, error: reason.message, data: keepOnError && previous.path === path ? previous.data : undefined,
        }));
      });
    return () => controller.abort();
  }, [path, revision, keepOnError]);
  const current = result.path === path ? result : undefined;
  return { data: current?.data, error: current?.error, reload: () => setRevision((n) => n + 1) };
}

export { formatMoney as money } from '@silver-medical/contracts/money';
export const formText = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
