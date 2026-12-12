import './globals.css';

import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { PwaRegistrar } from '@/components/web/PwaRegistrar';

export const metadata: Metadata = {
  title: 'Purrmate',
  description: 'A cozy chess experience for thinkers of all levels.',
  icons: {
    icon: '/assets/favicon.png',
    apple: '/assets/icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Purrmate',
  },
};

export const viewport: Viewport = {
  themeColor: '#1e1e2e',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
