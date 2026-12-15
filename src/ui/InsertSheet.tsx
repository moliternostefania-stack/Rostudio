import { useState } from 'react'
import { PART_ICONS } from './icons'
import { BRICK_COLORS, MATERIALS, PART_SPECS, getMaterial } from '../parts'
import type { InsertSettings, PartShape, Vec3 } from '../types'

type Props = {
  /** The shape the tool is armed with, if any. */
  shape: PartShape | null
  /** What the last insert in this place used. */
  last: InsertSettings
  onPick: (next: InsertSettings) => void
  /** Builds the parts the words ask for and says what it built. */
  onBuild: (task: string) => string
  onClose: () => void
}

const SIZES: { axis: 0 | 1 | 2; key: string; label: string }[] = [
  { axis: 0, key: 'X', label: 'Insert width' },
  { axis: 1, key: 'Y', label: 'Insert height' },
  { axis: 2, key: 'Z', label: 'Insert depth' },
]

export function InsertSheet({ shape, last, onPick, onBuild, onClose }: Props) {
  // The sheet opens on the place's last choices, and the shape it is armed with.
  const [draft, setDraft] = useState<InsertSettings>(() =>
    shape && shape !== last.shape ? { ...last, shape } : { ...last },
  )
  const [words, setWords] = useState('')
  const [built, setBuilt] = useState('')

  const build = () => {
    const task = words.trim()
    if (task === '') return
    setBuilt(onBuild(task))
  }

  const setSize = (axis: 0 | 1 | 2, raw: string) => {
    const value = Number(raw)
    if (raw === '' || !Number.isFinite(value)) return
    const size: Vec3 = [draft.size[0], draft.size[1], draft.size[2]]
    size[axis] = Math.min(512, Math.max(1, Math.round(value * 100) / 100))
    setDraft({ ...draft, size })
  }

  return (
    <div className="sheet-wrap" onClick={onClose} role="presentation">
      <section
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Insert part"
        onClick={(event) => event.stopPropagation()}
      >
        <h2>Insert part</h2>
        <p>
          Pick a shape, then tap the ground to place it. The size, colour and material stay
          from your last part in this place. Parts snap to a 4-stud grid.
        </p>

        <section className="insert-group">
          <h3>Build from words</h3>
          <div className="ai-ask">
            <input
              aria-label="Describe parts"
              placeholder="e.g. a red 8x1x8 block, a blue neon ball, 3 metal pipes"
              value={words}
              maxLength={200}
              onChange={(event) => setWords(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  build()
                }
              }}
            />
            <button
              type="button"
              className="ai-do"
              onClick={build}
              disabled={words.trim() === ''}
            >
              Build
            </button>
          </div>
          {built !== '' && (
            <p className="sheet-note" role="status">
              Added {built}. Undo takes it back.
            </p>
          )}
        </section>

        <section className="insert-group">
          <h3>Size · studs</h3>
          <div className="insert-sizes">
            {SIZES.map(({ axis, key, label }) => (
              <label className="insert-size" key={key}>
                <span>{key}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step={1}
                  min={1}
                  max={512}
                  aria-label={label}
                  value={draft.size[axis]}
                  onChange={(event) => setSize(axis, event.target.value)}
                />
              </label>
            ))}
          </div>
        </section>

        <section className="insert-group">
          <h3>Material</h3>
          <div className="materials">
            {MATERIALS.map((material) => (
              <button
                key={material.id}
                className="material"
                aria-label={material.label}
                aria-pressed={material.id === draft.material}
                onClick={() => setDraft({ ...draft, material: material.id })}
              >
                {material.label}
              </button>
            ))}
          </div>
        </section>

        <section className="insert-group">
          <h3>Colour</h3>
          <div className="palette">
            {BRICK_COLORS.map((brick) => (
              <button
                key={brick.hex}
                className="swatch"
                style={{ background: brick.hex }}
                aria-label={brick.name}
                aria-pressed={brick.hex.toLowerCase() === draft.color.toLowerCase()}
                onClick={() => setDraft({ ...draft, color: brick.hex })}
              />
            ))}
          </div>
          <div className="prop-row">
            <span className="prop-key">Custom</span>
            <input
              className="colorpick"
              type="color"
              aria-label="Insert colour"
              value={draft.color}
              onChange={(event) => setDraft({ ...draft, color: event.target.value })}
            />
          </div>
        </section>

        <div className="partgrid">
          {PART_SPECS.map((spec) => {
            const Icon = PART_ICONS[spec.shape]
            return (
                              <button
                  key={spec.shape}
                  className="parttile"
                  aria-pressed={spec.shape === draft.shape}
                  onClick={() =>
                    onPick({
                      ...draft,
                      shape: spec.shape,
                      // A spawn pad starts at its own flat 12 × 1 × 12 size.
                      ...(spec.shape === 'spawnLocation' && draft.shape !== 'spawnLocation'
                        ? { size: spec.size }
                        : {}),
                    })
                  }
                >
                <span className="parttile-art" style={{ background: draft.color }}>
                  <Icon size={26} />
                </span>
                <span className="parttile-label">{spec.label}</span>
                <small>
                  {draft.size[0]} × {draft.size[1]} × {draft.size[2]} studs
                </small>
              </button>
            )
          })}
        </div>

        <p className="insert-summary">
          Next part: {draft.size[0]} × {draft.size[1]} × {draft.size[2]} studs ·{' '}
          {getMaterial(draft.material).label}
        </p>

        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  )
}
