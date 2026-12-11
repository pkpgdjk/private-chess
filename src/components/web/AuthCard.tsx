import type { ReactNode } from 'react';

import { KnightMarkIcon } from '@/components/web/ClubIcons';

type AuthCardProps = {
  children: ReactNode;
};

export function AuthCard({ children }: AuthCardProps) {
  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="login-title">
        <div className="auth-card__brand" aria-hidden="true">
          <span className="auth-card__mark">
            <KnightMarkIcon height={22} width={22} />
          </span>
        </div>
        <div className="auth-card__heading">
          <h1 id="login-title">Private Chess</h1>
          <p className="auth-card__subtitle">Sign in to your study board</p>
        </div>
        {children}
      </section>
    </main>
  );
}
