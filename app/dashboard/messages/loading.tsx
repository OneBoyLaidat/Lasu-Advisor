export default function MessagesLoading() {
  return (
    <main className="page dm-page" aria-busy="true" aria-label="Loading messages">
      <div className="dm-shell card">
        <aside className="dm-sidebar">
          <div className="dm-sidebar-top" style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="skeleton-bar" style={{ width: 120, height: 24 }} />
              <div className="skeleton-bar" style={{ width: 72, height: 24, borderRadius: 999 }} />
            </div>
            <div className="skeleton-bar" style={{ width: '100%', height: 36, borderRadius: 10 }} />
            <div className="skeleton-bar" style={{ width: '100%', height: 40, borderRadius: 10 }} />
          </div>
          <div style={{ padding: 8, display: 'grid', gap: 8 }}>
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="dm-skeleton-item">
                <div className="skeleton-bar" style={{ width: 44, height: 44, borderRadius: '50%' }} />
                <div style={{ flex: 1, display: 'grid', gap: 8 }}>
                  <div className="skeleton-bar" style={{ width: '64%', height: 14 }} />
                  <div className="skeleton-bar" style={{ width: '88%', height: 12 }} />
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="dm-thread-pane">
          <div className="dm-skeleton-thread-header">
            <div className="skeleton-bar" style={{ width: 44, height: 44, borderRadius: '50%' }} />
            <div style={{ display: 'grid', gap: 8 }}>
              <div className="skeleton-bar" style={{ width: 176, height: 18 }} />
              <div className="skeleton-bar" style={{ width: 224, height: 12 }} />
            </div>
          </div>
          <div style={{ padding: 24, display: 'grid', gap: 16 }}>
            <div className="skeleton-bar" style={{ width: '52%', height: 56, borderRadius: 16 }} />
            <div
              className="skeleton-bar"
              style={{ width: '48%', height: 56, borderRadius: 16, justifySelf: 'end' }}
            />
            <div className="skeleton-bar" style={{ width: '60%', height: 48, borderRadius: 16 }} />
          </div>
        </section>
      </div>
    </main>
  );
}
