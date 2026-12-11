'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

import {
  HistoryIcon,
  KnightMarkIcon,
  PlayIcon,
  SlidersIcon,
  TacticsIcon,
} from '@/components/web/ClubIcons';
import type { CurrentUser } from '@/server/auth/currentUser';

import { LogoutButton } from './LogoutButton';

type AppShellProps = {
  children: ReactNode;
  user: CurrentUser;
};

const navItems = [
  { href: '/', label: 'Club', Icon: KnightMarkIcon },
  { href: '/play', label: 'Play', Icon: PlayIcon },
  { href: '/history', label: 'History', Icon: HistoryIcon },
  { href: '/tactics', label: 'Tactics', Icon: TacticsIcon },
  { href: '/settings', label: 'Settings', Icon: SlidersIcon },
] satisfies ReadonlyArray<{
  href: Route;
  label: string;
  Icon: typeof KnightMarkIcon;
}>;

export function AppShell({ children, user }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const isPlayScreen = pathname === '/play';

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
      data-menu-open={menuOpen}
      data-play-screen={isPlayScreen}
    >
      {!isPlayScreen ? (
        <>
          <header className="app-mobile-bar">
            <button
              aria-controls="app-sidebar"
              aria-expanded={menuOpen}
              aria-label="Open navigation menu"
              className="app-menu-button"
              onClick={() => setMenuOpen((open) => !open)}
              type="button"
            >
              <span aria-hidden="true" />
              <span aria-hidden="true" />
              <span aria-hidden="true" />
            </button>
            <div className="app-brand app-brand--mobile">
              <span className="app-brand__crest" aria-hidden="true">
                <KnightMarkIcon height={18} width={18} />
              </span>
              <div className="app-brand__copy">
                <strong className="app-brand__title">Private Chess</strong>
                <span className="app-brand__tagline">Study &amp; AI Coaching</span>
              </div>
            </div>
            <div className="app-user app-user--mobile" title={user.username}>
              <span className="app-user__name">{user.username}</span>
            </div>
          </header>

          <button
            aria-label="Close navigation menu"
            className="app-sidebar__overlay"
            onClick={closeMenu}
            type="button"
          />

          <aside className="app-sidebar" id="app-sidebar">
            <div className="app-sidebar__top">
              <div className="app-brand">
                <span className="app-brand__crest" aria-hidden="true">
                  <KnightMarkIcon height={18} width={18} />
                </span>
                <div className="app-brand__copy">
                  <strong className="app-brand__title">Private Chess</strong>
                  <span className="app-brand__tagline">Study &amp; AI Coaching</span>
                </div>
              </div>
              <div className="app-user" title={user.username}>
                <span className="app-user__name">{user.username}</span>
              </div>
            </div>
            <nav className="app-nav" aria-label="Primary">
              {navItems.map(({ href, label, Icon }) => {
                const isActive =
                  href === '/'
                    ? pathname === '/'
                    : pathname === href || pathname.startsWith(`${href}/`);

                return (
                  <Link
                    aria-current={isActive ? 'page' : undefined}
                    className="app-nav__link"
                    href={href}
                    key={href}
                    onClick={closeMenu}
                  >
                    <Icon height={15} width={15} />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
            <LogoutButton />
          </aside>
        </>
      ) : null}
      <main className="app-main">{children}</main>
    </div>
  );
}
