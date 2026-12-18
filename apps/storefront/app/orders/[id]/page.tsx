import { OrderPage } from '../../../features/shop/tracking';
import { LiveOrder } from '../../../features/connected/orders';
import { connected } from '../../../features/connected/server';

export const metadata = { title: 'Order details', robots: { index: false, follow: false }, referrer: 'no-referrer' } as const;
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams:Promise<{payment?:string}> }) {
  const { id } = await params;
  return connected() ? <LiveOrder id={id} paymentReturn={(await searchParams).payment==='return'}/> : <OrderPage id={id}/>;
}
