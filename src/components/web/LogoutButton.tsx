'use client';

import { useState } from 'react';

import { LogOutIcon } from '@/components/web/ClubIcons';

export function LogoutButton() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);

    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.assign('/login');
    }
  }

  return (
    <button
      className="logout-button"
      disabled={isLoggingOut}
      onClick={handleLogout}
      type="button"
    >
      <LogOutIcon height={15} width={15} />
      <span>{isLoggingOut ? 'Signing out…' : 'Sign out'}</span>
    </button>
  );
}
