export function PublishSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet-wrap" onClick={onClose} role="presentation">
      <section className="sheet" onClick={(event) => event.stopPropagation()}>
        <h2>Publish to Roblox</h2>
        <p>
          Sign in with Roblox arrives in Phase 3 and place upload in Phase 4, so publishing is not
          connected yet. This build is the Phase 1 interface shell.
        </p>
        <div className="sheet-actions">
          <button className="btn primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </section>
    </div>
  )
}
