export default function ProfileLoading() {
  return (
    <main className="page" aria-busy="true" aria-label="Loading profile settings">
      <header className="dash-header">
        <div className="dash-title-group" style={{ gap: 8 }}>
          <div className="skeleton-bar" style={{ width: 192, height: 16 }} />
          <div className="skeleton-bar" style={{ width: 224, height: 32 }} />
          <div className="skeleton-bar" style={{ width: 304, height: 16 }} />
        </div>
      </header>

      <div className="profile-grid">
        <section className="card panel" style={{ minHeight: 320 }}>
          <div className="skeleton-bar" style={{ width: 200, height: 24, marginBottom: 24 }} />
          <div className="info-grid" style={{ borderTop: 0, paddingTop: 0 }}>
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="info-tile">
                <div className="skeleton-bar" style={{ width: '48%', height: 12, marginBottom: 8 }} />
                <div className="skeleton-bar" style={{ width: '76%', height: 18 }} />
              </div>
            ))}
          </div>
        </section>

        <section className="card panel" style={{ minHeight: 320 }}>
          <div className="skeleton-bar" style={{ width: 208, height: 24, marginBottom: 24 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 44, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 44, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: 176, height: 40, borderRadius: 10 }} />
        </section>
      </div>
    </main>
  );
}
