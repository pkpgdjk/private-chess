import './globals.css';

import type { Metadata, Viewport } from 'next';
import { Anuphan, JetBrains_Mono, Spectral } from 'next/font/google';
import type { ReactNode } from 'react';

import { PwaRegistrar } from '@/components/web/PwaRegistrar';

const anuphan = Anuphan({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin', 'thai'],
  variable: '--font-sans',
  display: 'swap',
});

const spectral = Spectral({
  weight: ['500', '600', '700'],
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  weight: ['400', '500', '600'],
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Private Chess',
  description: 'A private chess trainer with AI coaching.',
  icons: {
    icon: '/assets/favicon.png',
    apple: '/assets/icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Private Chess',
  },
};

export const viewport: Viewport = {
  themeColor: '#0f1110',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      className={`${anuphan.variable} ${spectral.variable} ${jetbrainsMono.variable}`}
      lang="en"
    >
      <body>
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
