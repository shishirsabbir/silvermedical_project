import { CheckoutPage } from '../../features/shop/checkout';

export const metadata = { title: 'Checkout', robots: { index: false, follow: false } };
import { connected } from '../../features/connected/server';
import { LiveCheckout } from '../../features/connected/checkout';

export default function Page() { return connected() ? <LiveCheckout/> : <CheckoutPage/>; }
