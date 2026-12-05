import { MOVE_STEP, SCALE_STEP } from '../parts'
import type { Part, Tool } from '../types'

type Axis = 0 | 1 | 2

const AXES: { axis: Axis; label: string }[] = [
  { axis: 0, label: 'X' },
  { axis: 1, label: 'Y' },
  { axis: 2, label: 'Z' },
]

type Props = {
  tool: Tool
  part: Part
  /** Edits go to every selected part. */
  count: number
  onNudge: (axis: Axis, delta: number) => void
  onRotate: (degrees: number) => void
  onScale: (axis: Axis, delta: number) => void
}

/** The on-screen handles for the Move, Rotate and Scale tools. */
export function PartToolTray({ tool, part, count, onNudge, onRotate, onScale }: Props) {
  const who = count > 1 ? `${count} parts` : part.name

  if (tool === 'rotate') {
    return (
      <div className="parttray" role="group" aria-label={`Rotate ${who}`}>
        <span className="parttray-title">Rotate · 90° steps</span>
        <div className="parttray-row">
          <button
            className="rotatebtn"
            aria-label="Rotate 90 degrees left"
            onClick={() => onRotate(-90)}
          >
            −90°
          </button>
          <button
            className="rotatebtn"
            aria-label="Rotate 90 degrees right"
            onClick={() => onRotate(90)}
          >
            +90°
          </button>
        </div>
      </div>
    )
  }

  const move = tool === 'move'
  const step = move ? MOVE_STEP : SCALE_STEP
  const title = move ? 'Move' : 'Scale'

  return (
    <div className="parttray" role="group" aria-label={`${title} ${who}`}>
      <span className="parttray-title">
        {title} · {step}-stud steps · {who}
      </span>
      <div className="parttray-row">
        {AXES.map(({ axis, label }) => (
          <div className="axisgroup" key={label}>
            <span className="axislabel">{label}</span>
            <button
              className="nudge"
              aria-label={`${title} ${label} by minus ${step} studs`}
              onClick={() => (move ? onNudge(axis, -step) : onScale(axis, -step))}
            >
              −
            </button>
            <button
              className="nudge"
              aria-label={`${title} ${label} by plus ${step} studs`}
              onClick={() => (move ? onNudge(axis, step) : onScale(axis, step))}
            >
              +
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
