import type { ComponentType } from 'react'
import type { Tool } from '../types'
import {
  CopyIcon,
  CubeIcon,
  CursorIcon,
  MoveIcon,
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
  { id: 'duplicate', label: 'Duplicate', Icon: CopyIcon },
  { id: 'delete', label: 'Delete', Icon: TrashIcon },
]

type Props = {
  tool: Tool
  onSelect: (tool: Tool) => void
}

export function ToolRail({ tool, onSelect }: Props) {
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
    </div>
  )
}
