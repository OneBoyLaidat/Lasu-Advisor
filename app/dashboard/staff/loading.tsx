export default function StaffLoading() {
  return (
    <main className="page" aria-busy="true" aria-label="Loading staff management">
      <header className="dash-header">
        <div className="dash-title-group" style={{ gap: 8 }}>
          <div className="skeleton-bar" style={{ width: 208, height: 16 }} />
          <div className="skeleton-bar" style={{ width: 280, height: 32 }} />
          <div className="skeleton-bar" style={{ width: 344, height: 16 }} />
        </div>
      </header>

      <section className="admin-kpi-grid">
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className="card metric-card" style={{ minHeight: 136, gap: 16 }}>
            <div className="skeleton-bar" style={{ width: '56%', height: 14 }} />
            <div className="skeleton-bar" style={{ width: '36%', height: 32 }} />
            <div className="skeleton-bar" style={{ width: '72%', height: 14 }} />
          </div>
        ))}
      </section>

      <section className="card panel" style={{ marginTop: 24, minHeight: 320 }}>
        <div className="skeleton-bar" style={{ width: 232, height: 24, marginBottom: 24 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 56, marginBottom: 8 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 56, marginBottom: 8 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 56, marginBottom: 8 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 56 }} />
      </section>
    </main>
  );
}
