import { PART_ICONS } from './icons'
import { PART_SPECS } from '../parts'
import type { PartShape } from '../types'

type Props = {
  shape: PartShape | null
  onPick: (shape: PartShape) => void
  onClose: () => void
}

export function InsertSheet({ shape, onPick, onClose }: Props) {
  return (
    <div className="sheet-wrap" onClick={onClose} role="presentation">
      <section className="sheet" onClick={(event) => event.stopPropagation()}>
        <h2>Insert part</h2>
        <p>Pick a shape, then tap the ground to place it. Parts snap to a 4-stud grid.</p>
        <div className="partgrid">
          {PART_SPECS.map((spec) => {
            const Icon = PART_ICONS[spec.shape]
            return (
              <button
                key={spec.shape}
                className="parttile"
                aria-pressed={spec.shape === shape}
                onClick={() => onPick(spec.shape)}
              >
                <span className="parttile-art" style={{ background: spec.color }}>
                  <Icon size={26} />
                </span>
                <span className="parttile-label">{spec.label}</span>
                <small>
                  {spec.size[0]} × {spec.size[1]} × {spec.size[2]} studs
                </small>
              </button>
            )
          })}
        </div>
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  )
}
