import { SlidersIcon } from './icons'

export function PropertiesPanel() {
  return (
    <div className="empty">
      <SlidersIcon size={26} />
      <strong>Nothing selected</strong>
      <span>Tap a part in the viewport to see its properties.</span>
    </div>
  )
}
