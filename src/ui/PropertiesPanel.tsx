import { useEffect, useState } from 'react'
import { BRICK_COLORS, MATERIALS, getSpec } from '../parts'
import type { Part, PartMaterial } from '../types'
import { SlidersIcon } from './icons'

type Axis = 0 | 1 | 2

type Props = {
  part: Part | null
  /** How many parts the selection holds; edits go to all of them. */
  count: number
  /** `session` changes each time a field is focused, so a whole entry is one undo step. */
  onPosition: (axis: Axis, value: number, session: number) => void
  onSize: (axis: Axis, value: number, session: number) => void
  /** Free turn around each axis, in degrees. */
  onRotation: (axis: Axis, value: number, session: number) => void
  /** 0 is solid and 1 is invisible. */
  onTransparency: (value: number) => void
  /** False lets the Play-test character walk through the part. */
  onCanCollide: (value: boolean) => void
  onColor: (hex: string) => void
  onMaterial: (material: PartMaterial) => void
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
  onCommit: (value: number, session: number) => void
}

/** A number field that keeps what you type while you type it. */
function NumberField({ label, value, min, max, onCommit }: FieldProps) {
  const [draft, setDraft] = useState(() => format(value))
  const [session, setSession] = useState(0)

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
        onFocus={() => setSession((count) => count + 1)}
        onChange={(event) => {
          const raw = event.target.value
          setDraft(raw)
          const next = Number(raw)
          if (raw === '' || !Number.isFinite(next)) return
          onCommit(Math.min(max, Math.max(min, next)), session)
        }}
        onBlur={() => setDraft(format(value))}
      />
    </label>
  )
}

export function PropertiesPanel({
  part,
  count,
  onPosition,
  onSize,
  onRotation,
  onTransparency,
  onCanCollide,
  onColor,
  onMaterial,
}: Props) {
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
  const group = count > 1

  return (
    <div className="props">
      <div className="prop-head">
        <span className="prop-swatch" style={{ background: part.color }} />
        <span>
          <span className="prop-name">{group ? `${count} parts selected` : part.name}</span>
          <span className="prop-shape">
            {group ? `Shown: ${part.name}` : spec.label}
          </span>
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
            onCommit={(value, session) => onPosition(axis, value, session)}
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
            onCommit={(value, session) => onSize(axis, value, session)}
          />
        ))}
      </section>

      <section className="prop-group">
        <h3>Orientation · degrees</h3>
        {AXES.map(({ axis, label }) => (
          <NumberField
            key={`rotation-${label}`}
            label={label}
            value={part.rotation[axis]}
            min={-360}
            max={360}
            onCommit={(value, session) => onRotation(axis, value, session)}
          />
        ))}
      </section>

      <section className="prop-group">
        <h3>Appearance & collision</h3>
        <div className="prop-row">
          <span className="prop-key">Transparency</span>
          <span className="prop-val">{Math.round((part.transparency ?? 0) * 100)}%</span>
        </div>
        <input
          className="prop-slider"
          type="range"
          aria-label="Transparency"
          min={0}
          max={1}
          step={0.05}
          value={part.transparency ?? 0}
          onChange={(event) => onTransparency(Number(event.target.value))}
        />
        <label className="prop-row prop-toggle">
          <span className="prop-key">CanCollide</span>
          <input
            type="checkbox"
            aria-label="CanCollide"
            checked={part.canCollide !== false}
            onChange={(event) => onCanCollide(event.target.checked)}
          />
        </label>
      </section>

      <section className="prop-group">
        <h3>Material</h3>
        <div className="materials">
          {MATERIALS.map((material) => (
            <button
              key={material.id}
              className="material"
              aria-label={material.label}
              aria-pressed={part.material === material.id}
              onClick={() => onMaterial(material.id)}
            >
              {material.label}
            </button>
          ))}
        </div>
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
          <span className="prop-key">Custom</span>
          <input
            className="colorpick"
            type="color"
            aria-label="Custom colour"
            value={part.color}
            onChange={(event) => onColor(event.target.value)}
          />
        </div>
        <div className="prop-row">
          <span className="prop-key">Hex</span>
          <span className="prop-val">{part.color.toUpperCase()}</span>
        </div>
      </section>

      {group && (
        <p className="prop-note">
          Colour, material, transparency and CanCollide apply to all {count} selected parts;
          numbers edit {part.name}.
        </p>
      )}

      <p className="caption">
        The Move, Rotate and Scale tools snap to 4 studs; typed values are exact.
      </p>
    </div>
  )
}
