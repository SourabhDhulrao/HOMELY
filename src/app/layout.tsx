import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Navbar } from '@/components/ui/Navbar';
import { Footer } from '@/components/ui/Footer';
import { WishlistDrawer } from '@/components/ui/WishlistDrawer';
import { getSiteBaseUrl } from '@/lib/utils';

const siteBaseUrl = getSiteBaseUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteBaseUrl),
  title: {
    default: 'HOMELY — Thoughtful Finds for Beautiful Everyday Living',
    template: '%s | HOMELY',
  },
  description:
    'Discover curated home decor, kitchen essentials, and small-space organization tailored for Indian living. Aesthetic, affordable Amazon India finds.',
  keywords: [
    'home decor india',
    'kitchen organization india',
    'small apartment storage',
    'amazon india home finds',
    'budget home decor under 499',
    'aesthetic room decor',
    'homely living',
  ],
  authors: [{ name: 'HOMELY Editorial Team' }],
  creator: 'HOMELY',
  publisher: 'HOMELY',
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: siteBaseUrl,
    siteName: 'HOMELY',
    title: 'HOMELY — Thoughtful Finds for Beautiful Everyday Living',
    description:
      'Curated lifestyle finds, small space storage solutions, and budget-friendly home decor for Indian urban living.',
    images: [
      {
        url: '/brand/homely-og.png',
        width: 1200,
        height: 630,
        alt: 'HOMELY — Thoughtful Finds for Beautiful Everyday Living',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HOMELY — Thoughtful Finds for Beautiful Everyday Living',
    description: 'Curated home decor, kitchen essentials, and practical organization for Indian homes.',
    images: ['/brand/homely-og.png'],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://m.media-amazon.com" />
        <link rel="dns-prefetch" href="https://images-na.ssl-images-amazon.com" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;0,700;1,400;1,600&family=DM+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400;1,600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap"
        />
      </head>
      <body className="bg-ivory text-charcoal min-h-screen flex flex-col font-sans">
        <Providers>
          <Navbar />
          <main className="flex-1">{children}</main>
          <Footer />
          <WishlistDrawer />
        </Providers>
      </body>
    </html>
  );
}
