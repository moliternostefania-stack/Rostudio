import type { ComponentType, SVGProps } from 'react'
import type { PartShape } from '../types'

export type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const ChevronLeftIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
)

export const UndoIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M9 7.5L4.5 12 9 16.5" />
    <path d="M4.5 12h9a4.5 4.5 0 0 1 0 9H11" />
  </Svg>
)

export const RedoIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M15 7.5L19.5 12 15 16.5" />
    <path d="M19.5 12h-9a4.5 4.5 0 0 0 0 9H13" />
  </Svg>
)

export const ChevronDownIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
)

export const ChevronRightIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M9 5l7 7-7 7" />
  </Svg>
)

export const MoreIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="5.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="18.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
  </Svg>
)

export const PencilIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 20l4.2-1 11-11-3.2-3.2-11 11L4 20z" />
    <path d="M13.8 6l4.2 4.2" />
  </Svg>
)

export const CursorIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M6 4l12 7-5.2 1.4L11 19z" />
  </Svg>
)

export const MoveIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M12 3v18M3 12h18" />
    <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
  </Svg>
)

export const RotateIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M20 12a8 8 0 1 1-2.4-5.7" />
    <path d="M20 4v5h-5" />
  </Svg>
)

export const ScaleIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" />
    <path d="M14 14l6 6M20 14.5V20h-5.5" />
  </Svg>
)

export const CubeIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
    <path d="M12 12l8-4.5M12 12L4 7.5M12 12v9" />
  </Svg>
)

export const CopyIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5.5 15.5V6a2 2 0 0 1 2-2h9" />
  </Svg>
)

export const TrashIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 7h16M9.5 7V5h5v2M6.5 7l.9 13h9.2l.9-13" />
  </Svg>
)

export const LayersIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1z" />
    <path d="M3.5 12.6l8.5 4.6 8.5-4.6" />
  </Svg>
)

export const SlidersIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 8h9M19 8h1M4 16h3M13 16h7" />
    <circle cx="16" cy="8" r="2.2" />
    <circle cx="10" cy="16" r="2.2" />
  </Svg>
)

export const SunIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
  </Svg>
)

export const PeopleIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="10" cy="8.5" r="3" />
    <path d="M4.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    <path d="M16 6.2a3 3 0 0 1 0 5.6M17.5 14.4c1.6.7 2.7 2.2 2.7 4.1" />
  </Svg>
)

export const SearchIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </Svg>
)

export const CloseIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)

export const ShieldIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z" />
  </Svg>
)

export const PlugIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M9 3v5M15 3v5" />
    <path d="M7 8h10v2a5 5 0 0 1-10 0z" />
    <path d="M12 15v6" />
  </Svg>
)

export const GlobeIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17" />
    <path d="M12 3.5c2.4 2.4 3.6 5.4 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.4-3.6-8.5S9.6 5.9 12 3.5z" />
  </Svg>
)

export const DatabaseIcon = (props: IconProps) => (
  <Svg {...props}>
    <ellipse cx="12" cy="6" rx="7" ry="3" />
    <path d="M5 6v6c0 1.66 3.13 3 7 3s7-1.34 7-3V6" />
    <path d="M5 12v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6" />
  </Svg>
)

export const MonitorIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3.5" y="4.5" width="17" height="12" rx="2" />
    <path d="M9 20h6M12 16.5V20" />
  </Svg>
)

export const BackpackIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M7 9V7a5 5 0 0 1 10 0v2" />
    <rect x="4.5" y="9" width="15" height="11" rx="2.5" />
    <path d="M9 13h6M9 16h6" />
  </Svg>
)

export const SoundIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </Svg>
)

export const ChatIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 5.5h16v10H9l-5 4z" />
    <path d="M8 9h8M8 12h5" />
  </Svg>
)

export const ScriptIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M14 3v4h4" />
    <path d="M9 12h6M9 16h6" />
  </Svg>
)

export const FolderIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />
  </Svg>
)

export const PlusIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)

export const SphereIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <ellipse cx="12" cy="12" rx="8.5" ry="3.4" />
    <path d="M12 3.5v17" />
  </Svg>
)

export const CylinderIcon = (props: IconProps) => (
  <Svg {...props}>
    <ellipse cx="12" cy="6.5" rx="7.5" ry="3" />
    <path d="M4.5 6.5v11c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-11" />
  </Svg>
)

export const WedgeIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 19V8l16 11z" />
    <path d="M4 8h16" />
  </Svg>
)

export const CornerWedgeIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4 19V6l16 13z" />
    <path d="M4 6l16 13M4 19h16" />
  </Svg>
)

export const SpawnIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3.5" y="6.5" width="17" height="11" rx="2" />
    <circle cx="12" cy="12" r="2.2" />
    <path d="M12 3v3.5M12 17.5V21M5 4.5l2 2.4M19 4.5l-2 2.4M3 12h2M19 12h2M5 19.5l2-2.4M19 19.5l-2-2.4" />
  </Svg>
)

export const DuplicateIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
  </Svg>
)

export const PasteIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M9 4h6v2H9z" />
    <path d="M8 6H6v14h12V6h-2" />
    <path d="M9 11h6M9 15h6" />
  </Svg>
)

export const MultiIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="4" y="4" width="10" height="10" rx="2" />
    <rect x="10" y="10" width="10" height="10" rx="2" />
  </Svg>
)

export const FocusIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
  </Svg>
)

export const GridIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M4 10h16M4 14h16M10 4v16M14 4v16" />
  </Svg>
)

export const GearIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Svg>
)


export const OutputIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M7.5 9.5l3 2.5-3 2.5M12.5 15h4.5" />
  </Svg>
)

export const FrontViewIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="6" y="4.5" width="12" height="15" rx="1.5" />
    <path d="M9 8.5h6M9 12h6M9 15.5h4" />
  </Svg>
)

export const ResetCameraIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" />
    <path d="M4 4.5v4h4" />
  </Svg>
)

export const PART_ICONS: Record<PartShape, ComponentType<IconProps>> = {
  block: CubeIcon,
  sphere: SphereIcon,
  cylinder: CylinderIcon,
  wedge: WedgeIcon,
  cornerWedge: CornerWedgeIcon,
  spawnLocation: SpawnIcon,
}
