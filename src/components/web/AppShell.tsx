'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

import type { CurrentUser } from '@/server/auth/currentUser';

import { LogoutButton } from './LogoutButton';

type AppShellProps = {
  children: ReactNode;
  user: CurrentUser;
};

const navItems = [
  { href: '/', label: 'Home' },
  { href: '/play', label: 'Play' },
  { href: '/history', label: 'History' },
  { href: '/tactics', label: 'Tactics' },
  { href: '/settings', label: 'Settings' },
] satisfies ReadonlyArray<{ href: Route; label: string }>;

export function AppShell({ children, user }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const isPlayScreen = pathname === '/play';
  const isHomeScreen = pathname === '/';
  const hideAppChrome = isHomeScreen || isPlayScreen;

  const closeMenu = () => setMenuOpen(false);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <div
      className="app-shell"
      data-home-screen={isHomeScreen}
      data-menu-open={menuOpen}
      data-play-screen={isPlayScreen}
    >
      {!hideAppChrome ? (
        <>
          <header className="app-mobile-bar">
            <button
              aria-controls="app-sidebar"
              aria-expanded={menuOpen}
              aria-label="Open menu"
              className="app-menu-button"
              onClick={() => setMenuOpen((open) => !open)}
              type="button"
            >
              <span aria-hidden="true" />
              <span aria-hidden="true" />
              <span aria-hidden="true" />
            </button>
            <Link className="app-brand app-brand--mobile" href="/">
              <Image
                alt=""
                aria-hidden="true"
                className="app-brand__mark"
                height={600}
                loading="eager"
                priority
                src="/assets/logo-v3.webp"
                unoptimized
                width={360}
              />
              <div className="app-brand__copy">
                <strong className="app-brand__title">Purrmate</strong>
                <span className="app-brand__tagline">Chess for everyone</span>
              </div>
            </Link>
            <div className="app-user app-user--mobile" title={user.username}>
              <span className="app-user__name">{user.username}</span>
            </div>
          </header>

          <button
            aria-label="Close menu"
            className="app-sidebar__overlay"
            onClick={closeMenu}
            type="button"
          />

          <aside className="app-sidebar" id="app-sidebar">
            <div className="app-sidebar__top">
              <Link className="app-brand" href="/" onClick={closeMenu}>
                <Image
                  alt=""
                  aria-hidden="true"
                  className="app-brand__mark"
                  height={600}
                  loading="eager"
                  priority
                  src="/assets/logo-v3.webp"
                  unoptimized
                  width={360}
                />
                <div className="app-brand__copy">
                  <strong className="app-brand__title">Purrmate</strong>
                  <span className="app-brand__tagline">Chess for everyone</span>
                </div>
              </Link>
              <div className="app-user" title={user.username}>
                <span className="app-user__name">{user.username}</span>
              </div>
            </div>
            <nav className="app-nav" aria-label="Primary">
              {navItems.map((item) => {
                const isActive =
                  item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);

                return (
                  <Link
                    aria-current={isActive ? 'page' : undefined}
                    className="app-nav__link"
                    href={item.href}
                    key={item.href}
                    onClick={closeMenu}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <LogoutButton />
          </aside>
        </>
      ) : null}
      <main className="app-main">
        {children}
        {isPlayScreen ? (
          <div className="play-screen-exit">
            <Link aria-label="Back to home" href="/">
              ←
            </Link>
          </div>
        ) : null}
      </main>
    </div>
  );
}
