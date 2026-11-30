/** Shown the instant a case is clicked, while the case file (and the hours sheet) loads. */
export default function Loading() {
  return (
    <section className="pane cf-page">
      <div className="cf-head">
        <div>
          <div className="kicker">CASES · CASE FILE</div>
          <h1 className="display-h1 cf-loading-title">Opening the case file…</h1>
          <div className="cf-meta">Reading the case, its log and its billed time.</div>
        </div>
      </div>
      <div className="cf-grid">
        <div className="cf-main">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="cf-skel-row">
              <span className="cf-skel cf-skel-date" />
              <span className="cf-skel cf-skel-text" style={{ width: `${55 + ((i * 13) % 40)}%` }} />
            </div>
          ))}
        </div>
        <aside className="cf-side">
          <div className="cf-box cf-skel-box" />
          <div className="cf-box cf-skel-box" />
        </aside>
      </div>
    </section>
  );
}
