export type TemplateId = 'baseplate' | 'flat' | 'empty'

export type PartShape = 'block' | 'sphere' | 'cylinder' | 'wedge' | 'cornerWedge' | 'spawnLocation'

/** The Roblox materials a part can be made of. */
export type PartMaterial =
  | 'SmoothPlastic'
  | 'Neon'
  | 'Glass'
  | 'Metal'
  | 'Wood'
  | 'Brick'
  | 'Concrete'
  | 'Granite'
  | 'Marble'
  | 'Slate'
  | 'Cobblestone'
  | 'WoodPlanks'
  | 'Grass'
  | 'Sand'
  | 'Fabric'
  | 'Ice'
  | 'DiamondPlate'

/** An Explorer object that has no shape in the viewport. */
export type ScriptKind = 'Script' | 'LocalScript' | 'ModuleScript' | 'Folder'

export type ScriptItem = {
  id: string
  name: string
  kind: ScriptKind
  /** The part or script this one sits under in the Explorer. */
  parentId?: string
  /** The Luau code, saved with the place. */
  source?: string
}

/** A point or a size in studs: x, y, z. */
export type Vec3 = [number, number, number]

export type Part = {
  id: string
  name: string
  /** The part this one sits under in the Explorer, when it is grouped. */
  parentId?: string
  shape: PartShape
  /** Centre of the part, in studs. */
  position: Vec3
  /** Bounding size, in studs. */
  size: Vec3
  /** Rotation in degrees around x, y and z. */
  rotation: Vec3
  /** BrickColor-style hex, e.g. #a3a2a5. */
  color: string
  material: PartMaterial
  /** 0 is solid and 1 is invisible; absent means 0. */
  transparency?: number
  /** False lets the Play-test character walk through the part; absent means true. */
  canCollide?: boolean
}

/** Roblox Studio's Lighting service: time of day, brightness and fog distance. */
export type LightingSettings = {
  /** ClockTime in hours, 0 to 24. */
  clockTime: number
  /** Brightness multiplier, 0.2 to 3. */
  brightness: number
  /** How far the fog reaches, in studs. */
  fogEnd: number
}

/** The Insert tool's last choices in a place: what the next insert starts from. */
export type InsertSettings = {
  shape: PartShape
  /** Full size in studs, copied to the next part. */
  size: Vec3
  color: string
  material: PartMaterial
}

/** The MCP server a place hands to a coding tool. */
export type McpSettings = {
  /** The server's HTTP endpoint, for example https://example.com/mcp. */
  url: string
  /** Sent as `Authorization: Bearer <token>`. */
  token: string
}

export type Project = {
  id: string
  name: string
  template: TemplateId
  parts: Part[]
  /** Scripts, local scripts, module scripts and folders in the Explorer. */
  scripts?: ScriptItem[]
  /** Kept with the place; absent until the first insert is chosen. */
  insert?: InsertSettings
  /** Kept with the place; absent until the MCP tab is filled in. */
  mcp?: McpSettings
  /** Kept with the place; absent until Lighting is changed. */
  lighting?: LightingSettings
  updatedAt: number
  /** A small JPEG of the place, taken when you leave it. */
  thumbnail?: string
}

export type Tool =
  | 'select'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'part'
  | 'duplicate'
  | 'copy'
  | 'paste'
  | 'delete'
