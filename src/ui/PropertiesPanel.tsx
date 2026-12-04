import { getSpec } from '../parts'
import type { Part } from '../types'
import { SlidersIcon } from './icons'

function format(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export function PropertiesPanel({ part }: { part: Part | null }) {
  if (!part) {
    return (
      <div className="empty">
        <SlidersIcon size={26} />
        <strong>Nothing selected</strong>
        <span>Tap a part in the viewport to see its properties.</span>
      </div>
    )
  }

  const spec = getSpec(part.shape)
  const [x, y, z] = part.position
  const [sx, sy, sz] = part.size

  return (
    <div className="props">
      <div className="prop-head">
        <span className="prop-swatch" style={{ background: part.color }} />
        <span>
          <span className="prop-name">{part.name}</span>
          <span className="prop-shape">{spec.label}</span>
        </span>
      </div>

      <section className="prop-group">
        <h3>Position · studs</h3>
        <div className="prop-row">
          <span className="prop-key">X</span>
          <span className="prop-val">{format(x)}</span>
        </div>
        <div className="prop-row">
          <span className="prop-key">Y</span>
          <span className="prop-val">{format(y)}</span>
        </div>
        <div className="prop-row">
          <span className="prop-key">Z</span>
          <span className="prop-val">{format(z)}</span>
        </div>
      </section>

      <section className="prop-group">
        <h3>Size · studs</h3>
        <div className="prop-row">
          <span className="prop-key">X</span>
          <span className="prop-val">{format(sx)}</span>
        </div>
        <div className="prop-row">
          <span className="prop-key">Y</span>
          <span className="prop-val">{format(sy)}</span>
        </div>
        <div className="prop-row">
          <span className="prop-key">Z</span>
          <span className="prop-val">{format(sz)}</span>
        </div>
      </section>

      <section className="prop-group">
        <h3>Appearance</h3>
        <div className="prop-row">
          <span className="prop-key">Color</span>
          <span className="prop-val">{part.color.toUpperCase()}</span>
        </div>
        <div className="prop-row">
          <span className="prop-key">Material</span>
          <span className="prop-val">SmoothPlastic</span>
        </div>
      </section>

      <p className="caption">Values are read-only in this build.</p>
    </div>
  )
}
