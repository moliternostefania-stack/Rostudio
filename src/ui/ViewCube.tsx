import { useState } from 'react'
import type { CameraView } from '../viewport/createViewport'

type Props = {
  /** Camera heading and tilt in whole degrees, the same values the joystick readout shows. */
  yaw: number
  pitch: number
  onView: (view: CameraView) => void
}

const VIEWS: { view: CameraView; label: string }[] = [
  { view: 'top', label: 'Top' },
  { view: 'front', label: 'Front' },
  { view: 'back', label: 'Back' },
  { view: 'left', label: 'Left' },
  { view: 'right', label: 'Right' },
  { view: 'iso', label: 'Isometric' },
]

/**
 * Studio's view selector: a small cube that turns with the camera. Tap the
 * cube to pick a face to look from.
 */
export function ViewCube({ yaw, pitch, onView }: Props) {
  const [open, setOpen] = useState(false)

  return (
    <div className="viewcube" role="group" aria-label="View selector">
      <button
        type="button"
        className="viewcube-trigger"
        aria-label="View cube"
        aria-expanded={open}
        onClick={() => setOpen((showing) => !showing)}
      >
        <span className="viewcube-stage" aria-hidden="true">
          <span
            className="viewcube-cube"
            data-yaw={yaw}
            data-pitch={pitch}
            style={{ transform: `rotateX(${pitch}deg) rotateY(${-yaw}deg)` }}
          >
            <span className="viewcube-face top">Top</span>
            <span className="viewcube-face front">Front</span>
            <span className="viewcube-face back">Back</span>
            <span className="viewcube-face right">Right</span>
            <span className="viewcube-face left">Left</span>
            <span className="viewcube-face bottom" />
          </span>
        </span>
      </button>

      {open && (
        <div className="viewcube-menu" role="group" aria-label="View cube views">
          {VIEWS.map(({ view, label }) => (
            <button
              key={view}
              type="button"
              className="viewcube-option"
              aria-label={`View ${view}`}
              onClick={() => {
                onView(view)
                setOpen(false)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
