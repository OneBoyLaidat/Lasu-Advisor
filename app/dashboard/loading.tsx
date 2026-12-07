export default function DashboardLoading() {
  return (
    <main className="page" aria-busy="true" aria-label="Loading dashboard">
      <div className="dash-header">
        <div className="dash-title-group" style={{ gap: 8 }}>
          <div className="skeleton-bar" style={{ width: 160, height: 16 }} />
          <div className="skeleton-bar" style={{ width: 280, height: 32 }} />
          <div className="skeleton-bar" style={{ width: 224, height: 16 }} />
        </div>
        <div className="skeleton-bar" style={{ width: 240, height: 56, borderRadius: 14 }} />
      </div>

      <section className="kpi-only-grid">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="card metric-card" style={{ minHeight: 144, gap: 16 }}>
            <div className="skeleton-bar" style={{ width: '56%', height: 16 }} />
            <div className="skeleton-bar" style={{ width: '40%', height: 32 }} />
            <div className="skeleton-bar" style={{ width: '72%', height: 16 }} />
          </div>
        ))}
      </section>

      <div
        className="card"
        style={{
          marginTop: 24,
          padding: '20px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div className="skeleton-bar" style={{ width: 48, height: 48, borderRadius: '50%' }} />
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="skeleton-bar" style={{ width: 144, height: 12 }} />
            <div className="skeleton-bar" style={{ width: 200, height: 18 }} />
            <div className="skeleton-bar" style={{ width: 240, height: 14 }} />
          </div>
        </div>
        <div className="skeleton-bar" style={{ width: 152, height: 40, borderRadius: 10 }} />
      </div>

      <section className="dash-workspace-grid">
        <div className="card panel" style={{ minHeight: 304 }}>
          <div className="skeleton-bar" style={{ width: 224, height: 24, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 64, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 64 }} />
        </div>
        <div className="card panel" style={{ minHeight: 304 }}>
          <div className="skeleton-bar" style={{ width: 192, height: 24, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 88, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 88 }} />
        </div>
      </section>
    </main>
  );
}
