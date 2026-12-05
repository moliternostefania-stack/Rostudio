import type { ComponentType } from 'react'
import type { Tool } from '../types'
import {
  CopyIcon,
  CubeIcon,
  CursorIcon,
  DuplicateIcon,
  MoveIcon,
  MultiIcon,
  PasteIcon,
  RotateIcon,
  ScaleIcon,
  TrashIcon,
  type IconProps,
} from './icons'

type ToolSpec = { id: Tool; label: string; Icon: ComponentType<IconProps> }

const TRANSFORM_TOOLS: ToolSpec[] = [
  { id: 'select', label: 'Select', Icon: CursorIcon },
  { id: 'move', label: 'Move', Icon: MoveIcon },
  { id: 'rotate', label: 'Rotate', Icon: RotateIcon },
  { id: 'scale', label: 'Scale', Icon: ScaleIcon },
]

const PART_TOOLS: ToolSpec[] = [
  { id: 'part', label: 'Insert part', Icon: CubeIcon },
  { id: 'duplicate', label: 'Duplicate', Icon: DuplicateIcon },
  { id: 'copy', label: 'Copy', Icon: CopyIcon },
  { id: 'paste', label: 'Paste', Icon: PasteIcon },
  { id: 'delete', label: 'Delete', Icon: TrashIcon },
]

type Props = {
  tool: Tool
  /** Taps add to the selection instead of replacing it. */
  multi: boolean
  onSelect: (tool: Tool) => void
  onToggleMulti: () => void
}

export function ToolRail({ tool, multi, onSelect, onToggleMulti }: Props) {
  const renderTool = (spec: ToolSpec) => (
    <button
      key={spec.id}
      className="tool"
      aria-label={spec.label}
      aria-pressed={tool === spec.id}
      onClick={() => onSelect(spec.id)}
    >
      <spec.Icon size={20} />
    </button>
  )

  return (
    <div className="toolrail" role="toolbar" aria-label="Tools">
      {TRANSFORM_TOOLS.map(renderTool)}
      <div className="tool-divider" />
      {PART_TOOLS.map(renderTool)}
      <div className="tool-divider" />
      <button
        className="tool"
        aria-label="Multi"
        aria-pressed={multi}
        onClick={onToggleMulti}
      >
        <MultiIcon size={20} />
      </button>
    </div>
  )
}
