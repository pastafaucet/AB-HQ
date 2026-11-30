/** Shown at once while the log (and the hours sheet) loads. */
export default function Loading() {
  return (
    <section className="pane cf-page">
      <div className="cf-head">
        <div>
          <div className="kicker">WORK · LOG</div>
          <h1 className="display-h1 cf-loading-title">Gathering the log…</h1>
        </div>
      </div>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="cf-skel-row">
          <span className="cf-skel cf-skel-date" />
          <span className="cf-skel cf-skel-text" style={{ width: `${50 + ((i * 17) % 40)}%` }} />
        </div>
      ))}
    </section>
  );
}
