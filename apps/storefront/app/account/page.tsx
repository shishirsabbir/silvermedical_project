import type { Metadata } from 'next';
import { connected } from '../../features/connected/server';
import { LiveAccount } from '../../features/connected/account';
import { AccountHub } from '../../features/account/account-hub';
import '../../features/support/service.css';

export const metadata: Metadata = { title: 'Your account', description: 'Manage your SilverMedical profile, orders, addresses and professional access.', robots: { index: false, follow: false } };
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ view?: string | string[]; next?: string | string[]; token?:string }> }) {
  const query = await searchParams;
  if (connected()) return <LiveAccount view={typeof query.view==='string'?query.view:'profile'} returnToCheckout={query.next==='/checkout'} token={query.token}/>;
  return <AccountHub view={typeof query.view === 'string' ? query.view : 'profile'} returnToCheckout={query.next === '/checkout'}/>;
}
