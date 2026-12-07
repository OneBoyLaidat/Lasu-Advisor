export default function ResultsLoading() {
  return (
    <main className="page results-page" aria-busy="true" aria-label="Loading academic results">
      <header className="dash-header">
        <div className="dash-title-group" style={{ gap: 8 }}>
          <div className="skeleton-bar" style={{ width: 192, height: 16 }} />
          <div className="skeleton-bar" style={{ width: 256, height: 32 }} />
          <div className="skeleton-bar" style={{ width: 320, height: 16 }} />
        </div>
      </header>

      <section className="results-summary-grid">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="card metric-card" style={{ minHeight: 136, gap: 16 }}>
            <div className="skeleton-bar" style={{ width: '52%', height: 14 }} />
            <div className="skeleton-bar" style={{ width: '36%', height: 32 }} />
            <div className="skeleton-bar" style={{ width: '68%', height: 14 }} />
          </div>
        ))}
      </section>

      <section className="card panel" style={{ marginTop: 24, minHeight: 240 }}>
        <div className="skeleton-bar" style={{ width: 240, height: 24, marginBottom: 16 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 120, marginBottom: 16 }} />
        <div className="skeleton-bar" style={{ width: 184, height: 40, borderRadius: 10 }} />
      </section>

      <section className="card panel" style={{ marginTop: 24, minHeight: 224 }}>
        <div className="skeleton-bar" style={{ width: 216, height: 24, marginBottom: 16 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 48, marginBottom: 8 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 48, marginBottom: 8 }} />
        <div className="skeleton-bar" style={{ width: '100%', height: 48 }} />
      </section>
    </main>
  );
}
