import { BasketPage } from '../../features/shop/basket';

export const metadata = { title: 'Saved products', robots: { index: false, follow: false } };
import { connected } from '../../features/connected/server';
import { LiveBasket } from '../../features/connected/basket';

export default function Page() { return connected() ? <LiveBasket savedOnly/> : <BasketPage savedOnly/>; }
