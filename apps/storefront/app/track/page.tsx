import { TrackPage } from '../../features/shop/tracking';

export const metadata = { title: 'Track an order', robots: { index: false, follow: false } };
import { connected } from '../../features/connected/server';
import { LiveTracking } from '../../features/connected/orders';

export default function Page() { return connected() ? <LiveTracking/> : <TrackPage/>; }
