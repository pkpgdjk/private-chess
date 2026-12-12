import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Purrmate',
    short_name: 'Purrmate',
    description: 'A cozy chess experience with Stockfish and AI coaching.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#1e1e2e',
    theme_color: '#1e1e2e',
    icons: [
      {
        src: '/assets/icon.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  };
}
