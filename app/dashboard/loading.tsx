export default function DashboardLoading() {
  return (
    <main className="page" aria-busy="true" aria-label="Loading workspace">
      <div className="dash-header">
        <div className="dash-title-group" style={{ gap: 10 }}>
          <div className="skeleton-bar" style={{ width: 160, height: 14 }} />
          <div className="skeleton-bar" style={{ width: 260, height: 32 }} />
          <div className="skeleton-bar" style={{ width: 210, height: 16 }} />
        </div>
        <div className="skeleton-bar" style={{ width: 190, height: 54, borderRadius: 12 }} />
      </div>

      <section className="kpi-only-grid">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="card metric-card" style={{ minHeight: 138 }}>
            <div className="skeleton-bar" style={{ width: '55%', height: 14 }} />
            <div className="skeleton-bar" style={{ width: '40%', height: 32 }} />
            <div className="skeleton-bar" style={{ width: '72%', height: 13 }} />
          </div>
        ))}
      </section>

      <section className="dash-workspace-grid">
        <div className="card panel" style={{ minHeight: 280 }}>
          <div className="skeleton-bar" style={{ width: 220, height: 22, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 58, marginBottom: 10 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 58 }} />
        </div>
        <div className="card panel" style={{ minHeight: 280 }}>
          <div className="skeleton-bar" style={{ width: 190, height: 22, marginBottom: 16 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 84, marginBottom: 10 }} />
          <div className="skeleton-bar" style={{ width: '100%', height: 84 }} />
        </div>
      </section>
    </main>
  );
}
