import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

type Props = {
  /** Read out by a screen reader, for example "Camera joystick". */
  label: string
  /** x is right, y is up, both from -1 to 1. Called with 0, 0 on release. */
  onChange: (x: number, y: number) => void
  /** Called when the thumb is held and again when it is let go. */
  onActive?: (active: boolean) => void
}

/**
 * A thumb stick: drag the knob to steer the camera in the studio or the
 * character in a play test. The knob springs back to the middle when it is
 * released, so nothing keeps moving on its own.
 */
export function Joystick({ label, onChange, onActive }: Props) {
  const [active, setActive] = useState(false)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const pointer = useRef<number | null>(null)

  const travel = (base: HTMLElement) => base.getBoundingClientRect().width * 0.32

  const steer = (base: HTMLElement, clientX: number, clientY: number) => {
    const rect = base.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const dx = clientX - cx
    const dy = clientY - cy
    const limit = Math.max(rect.width / 2 - 16, 24)
    const length = Math.hypot(dx, dy)
    const scale = length > limit ? limit / length : 1
    const x = (dx * scale) / limit
    const y = (-dy * scale) / limit
    setOffset({ x: x * travel(base), y: y * travel(base) })
    onChange(x, y)
  }

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointer.current !== null) return
    event.preventDefault()
    pointer.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    setActive(true)
    onActive?.(true)
    steer(event.currentTarget, event.clientX, event.clientY)
  }

  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return
    event.preventDefault()
    steer(event.currentTarget, event.clientX, event.clientY)
  }

  const release = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return
    pointer.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setActive(false)
    setOffset({ x: 0, y: 0 })
    onChange(0, 0)
    onActive?.(false)
  }

  return (
    <div
      className="joystick"
      role="group"
      aria-label={label}
      data-active={active}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <div
        className="joystick-knob"
        data-active={active ? 'true' : 'false'}
        style={active ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}
      />
    </div>
  )
}
