import { useEffect, useState } from 'react'
import { BRICK_COLORS, getSpec } from '../parts'
import type { Part } from '../types'
import { SlidersIcon } from './icons'

type Axis = 0 | 1 | 2

type Props = {
  part: Part | null
  onPosition: (axis: Axis, value: number) => void
  onSize: (axis: Axis, value: number) => void
  onColor: (hex: string) => void
}

const AXES: { axis: Axis; label: string }[] = [
  { axis: 0, label: 'X' },
  { axis: 1, label: 'Y' },
  { axis: 2, label: 'Z' },
]

function format(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

type FieldProps = {
  label: string
  value: number
  min: number
  max: number
  onCommit: (value: number) => void
}

/** A number field that keeps what you type while you type it. */
function NumberField({ label, value, min, max, onCommit }: FieldProps) {
  const [draft, setDraft] = useState(() => format(value))

  useEffect(() => {
    setDraft(format(value))
  }, [value])

  return (
    <label className="prop-row">
      <span className="prop-key">{label}</span>
      <input
        className="prop-input"
        type="number"
        inputMode="decimal"
        step={1}
        min={min}
        max={max}
        value={draft}
        onChange={(event) => {
          const raw = event.target.value
          setDraft(raw)
          const next = Number(raw)
          if (raw === '' || !Number.isFinite(next)) return
          onCommit(Math.min(max, Math.max(min, next)))
        }}
        onBlur={() => setDraft(format(value))}
      />
    </label>
  )
}

export function PropertiesPanel({ part, onPosition, onSize, onColor }: Props) {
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
        {AXES.map(({ axis, label }) => (
          <NumberField
            key={`position-${label}`}
            label={label}
            value={part.position[axis]}
            min={axis === 1 ? part.size[1] / 2 : -255}
            max={axis === 1 ? 400 : 255}
            onCommit={(value) => onPosition(axis, value)}
          />
        ))}
      </section>

      <section className="prop-group">
        <h3>Size · studs</h3>
        {AXES.map(({ axis, label }) => (
          <NumberField
            key={`size-${label}`}
            label={label}
            value={part.size[axis]}
            min={1}
            max={512}
            onCommit={(value) => onSize(axis, value)}
          />
        ))}
      </section>

      <section className="prop-group">
        <h3>Colour</h3>
        <div className="palette">
          {BRICK_COLORS.map((brick) => (
            <button
              key={brick.hex}
              className="swatch"
              style={{ background: brick.hex }}
              aria-label={brick.name}
              aria-pressed={brick.hex.toLowerCase() === part.color.toLowerCase()}
              onClick={() => onColor(brick.hex)}
            />
          ))}
        </div>
        <div className="prop-row">
          <span className="prop-key">Hex</span>
          <span className="prop-val">{part.color.toUpperCase()}</span>
        </div>
        <div className="prop-row">
          <span className="prop-key">Material</span>
          <span className="prop-val">SmoothPlastic</span>
        </div>
      </section>

      <p className="caption">
        The Move, Rotate and Scale tools snap to 4 studs; typed values are exact.
      </p>
    </div>
  )
}
