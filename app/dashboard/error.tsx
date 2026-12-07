'use client';

import { useEffect } from 'react';
import { Icon } from '@/components/icons';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Dashboard load error:', error);
  }, [error]);

  return (
    <main className="page">
      <section
        className="card panel"
        style={{ maxWidth: 560, margin: '36px auto' }}
      >
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="alert" size={20} />
            </div>
            <div>
              <h1 className="panel-title">Workspace could not be opened</h1>
              <p className="panel-copy">
                Your session may need a refresh, or the database service responded
                with an error.
              </p>
            </div>
          </div>
        </div>

        {error.message ? (
          <div className="notice error" role="alert">
            <Icon name="alert" size={16} />
            <span>{error.message}</span>
          </div>
        ) : null}

        <div className="card-actions">
          <button type="button" className="primary-button" onClick={reset}>
            <Icon name="arrow" size={16} />
            <span>Retry workspace</span>
          </button>
          <form action="/api/auth/signout" method="post">
            <button type="submit" className="secondary-button">
              <Icon name="logout" size={16} />
              <span>Sign out and return to login</span>
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
