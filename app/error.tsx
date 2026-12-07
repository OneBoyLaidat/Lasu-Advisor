'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { Icon } from '@/components/icons';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Portal load error:', error);
  }, [error]);

  return (
    <AppShell brandHref="/">
      <main className="page">
        <section
          className="card panel"
          style={{ maxWidth: 560, margin: '40px auto' }}
        >
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="alert" size={20} />
              </div>
              <div>
                <h1 className="panel-title">Unable to load portal page</h1>
                <p className="panel-copy">
                  A temporary connection or rendering error interrupted this page.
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
              <span>Try again</span>
            </button>
            <Link href="/" className="secondary-button">
              <span>Return to Sign In</span>
            </Link>
          </div>
        </section>
      </main>
    </AppShell>
  );
}
