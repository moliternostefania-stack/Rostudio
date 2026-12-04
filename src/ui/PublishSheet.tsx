export function PublishSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet-wrap" onClick={onClose} role="presentation">
      <section className="sheet" onClick={(event) => event.stopPropagation()}>
        <h2>Publish to Roblox</h2>
        <p>
          Roblox sign-in and place upload are not connected yet, so there is nowhere to publish to
          for now. Your parts are saved on this device.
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
