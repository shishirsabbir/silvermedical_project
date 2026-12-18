import type { Metadata } from 'next';
import { connected, products } from '../features/connected/server';
import { SilverEditStorefront } from '../features/home/storefront';

const title = 'The Silver Edit | SilverMedical';
const description = 'Explore The Silver Edit, a considered collection of diagnostic instruments, medical supplies and practice essentials from SilverMedical.';
const sharingImage = {
  url: '/brand/identity/silver-edit-social.png',
  width: 1200,
  height: 630,
  type: 'image/png',
  alt: 'The Silver Edit by SilverMedical. Instruments and practice essentials. The silver interlocking mark on emerald.',
};

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website', locale: 'en_GB', siteName: 'SilverMedical', url: '/',
    title, description, images: [sharingImage],
  },
  twitter: { card: 'summary_large_image', title, description, images: [sharingImage] },
  robots: { index: false, follow: false },
};

export default async function HomePage() {
  return <SilverEditStorefront items={connected() ? (await products(new URLSearchParams({limit:'24'}))).items : undefined} />;
}
