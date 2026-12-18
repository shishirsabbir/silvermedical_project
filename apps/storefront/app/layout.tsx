import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ToastProvider } from '@silver-medical/ui/overlays';
import { AccountProvider } from '../features/account/account-provider';
import { ShopProvider } from '../features/shop/shop-provider';
import { StoreFrame } from '../features/shell/store-frame';
import '@silver-medical/ui/tokens.css';
import './globals.css';
import { connected, deliveryTerritory, openMarkets } from '../features/connected/server';
import { ConnectedSession } from '../features/connected/session';
import '@silver-medical/ui/controls.css';
import '@silver-medical/ui/navigation.css';
import '@silver-medical/ui/overlays.css';
import '@silver-medical/ui/commerce.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://silvermedical.co.uk'),
  title: { default: 'SilverMedical | The Silver Edit', template: '%s | SilverMedical' },
  description: 'Explore the SilverMedical collection of instruments, practice equipment and everyday medical supplies.',
  icons: {
    icon: [
      { url: '/favicon.ico', type: 'image/x-icon', sizes: '16x16 32x32 48x48' },
      { url: '/brand/identity/favicon.svg', type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: { url: '/brand/identity/apple-touch-icon.png', type: 'image/png', sizes: '180x180' },
  },
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body><ToastProvider>{connected() ? <ConnectedSession territory={await deliveryTerritory()} markets={await openMarkets()}><StoreFrame>{children}</StoreFrame></ConnectedSession> :
        <AccountProvider><ShopProvider><StoreFrame>{children}</StoreFrame></ShopProvider></AccountProvider>}</ToastProvider></body>
    </html>
  );
}
