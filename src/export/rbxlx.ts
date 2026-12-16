import { DEFAULT_LIGHTING, skyLook } from '../lighting'
import { PLATE_SIZE } from '../parts'
import type { LightingSettings, Part, PartMaterial, PartShape, Project } from '../types'

/** Roblox's classic baseplate is 512 × 16 × 512 studs, matching the viewport. */
const PLATE_HEIGHT = 16

/** `Enum.PartType` for each shape this studio can make. */
const SHAPE_TOKEN: Record<PartShape, number> = {
  sphere: 0,
  block: 1,
  cylinder: 2,
  wedge: 3,
  cornerWedge: 4,
  spawnLocation: 1,
}
/** `Enum.Material` for every material a part can be made of. */
const MATERIAL_TOKEN: Record<PartMaterial, number> = {
  SmoothPlastic: 272,
  Neon: 288,
  Glass: 1568,
  Metal: 1088,
  Wood: 512,
  Brick: 848,
  Concrete: 816,
  Granite: 832,
  Marble: 784,
  Slate: 800,
  Cobblestone: 880,
  WoodPlanks: 528,
  Grass: 1280,
  Sand: 1296,
  Fabric: 1312,
  Ice: 1536,
  DiamondPlate: 1056,
}

/** How see-through a material is in the export; only Glass and Ice let light in. */
const MATERIAL_TRANSPARENCY: Partial<Record<PartMaterial, string>> = {
  Glass: '0.35',
  Ice: '0.25',
}
/** `Enum.Material.SmoothPlastic`, for the baseplate. */
const SMOOTH_PLASTIC = 272
/** `Enum.SurfaceType.Studs`, for the studded baseplate. */
const STUDS = 3

/**
 * A Roblox place file: XML with a Workspace holding the baseplate and every
 * part, so the build opens in Roblox Studio with its sizes, colours and turns
 * intact. This is the `.rbxlx` format Studio writes itself.
 */
export function placeToRbxlx(project: Project): string {
  const items: string[] = []
  let referent = 1
  if (project.template !== 'empty') items.push(baseplateItem(referent++))
  for (const part of project.parts) items.push(partItem(part, referent++))
  const lighting = lightingItem(project.lighting ?? DEFAULT_LIGHTING, referent++)

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">',
    '\t<External>null</External>',
    '\t<External>nil</External>',
    '\t<Item class="Workspace" referent="RBX0">',
    '\t\t<Properties>',
    '\t\t\t<string name="Name">Workspace</string>',
    '\t\t\t<bool name="FilteringEnabled">true</bool>',
    '\t\t</Properties>',
    ...items,
    '\t</Item>',
    lighting,
    '</roblox>',
    '',
  ].join('\n')
}

/** `Rostudio - Place 1.rbxlx`, safe to hand to a file picker or share sheet. */
export function placeFileName(project: Project): string {
  const name = project.name.replace(/[^a-z0-9 _-]/gi, '').trim() || 'Place'
  return `Rostudio - ${name}.rbxlx`
}

function partItem(part: Part, referent: number): string {
  // A Roblox wedge's tall face is at +Z; ours is at -Z, so the export turns it
  // half a turn to slope the same way it does on the phone.
  const yaw = part.rotation[1] + (part.shape === 'wedge' ? 180 : 0)
  const baseTransparency = Number(MATERIAL_TRANSPARENCY[part.material] ?? 0)
  const transparency = Math.min(1, baseTransparency + (part.transparency ?? 0))
  const properties = [
    name(part.name),
    cframe(part.position[0], part.position[1], part.position[2], [
      part.rotation[0],
      yaw,
      part.rotation[2],
    ]),
    vector3('size', part.size),
    `<Color3uint8 name="Color3uint8">${color3uint8(part.color)}</Color3uint8>`,
    `<token name="shape">${SHAPE_TOKEN[part.shape]}</token>`,
    `<token name="Material">${MATERIAL_TOKEN[part.material]}</token>`,
    `<float name="Transparency">${num(transparency)}</float>`,
    '<bool name="Anchored">true</bool>',
    `<bool name="CanCollide">${part.canCollide !== false}</bool>`,
  ]
  if (part.shape === 'spawnLocation') {
    properties.push(
      '<bool name="Neutral">true</bool>',
      '<bool name="Enabled">true</bool>',
      '<float name="Duration">0</float>',
    )
  }
  const className = part.shape === 'spawnLocation' ? 'SpawnLocation' : 'Part'
  return item(referent, properties, className)
}

function lightingItem(lighting: LightingSettings, referent: number): string {
  const horizon = skyLook(lighting).horizon
  return [
    `\t<Item class="Lighting" referent="RBX${referent}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">Lighting</string>',
    `\t\t\t<float name="ClockTime">${num(lighting.clockTime)}</float>`,
    `\t\t\t<float name="Brightness">${num(lighting.brightness)}</float>`,
    `\t\t\t<Color3uint8 name="FogColor">${color3uint8(horizon)}</Color3uint8>`,
    `\t\t\t<float name="FogEnd">${num(lighting.fogEnd)}</float>`,
    '\t\t</Properties>',
    '\t</Item>',
  ].join('\n')
}

function baseplateItem(referent: number): string {
  return item(
    referent,
    [
      name('Baseplate'),
      cframe(0, -PLATE_HEIGHT / 2, 0, [0, 0, 0]),
      vector3('size', [PLATE_SIZE, PLATE_HEIGHT, PLATE_SIZE]),
      `<Color3uint8 name="Color3uint8">${color3uint8('#a3a2a5')}</Color3uint8>`,
      `<token name="Material">${SMOOTH_PLASTIC}</token>`,
      `<token name="TopSurface">${STUDS}</token>`,
      '<bool name="Anchored">true</bool>',
    ],
  )
}

function item(referent: number, properties: string[], className = 'Part'): string {
  return [
    `\t\t<Item class="${className}" referent="RBX${referent}">`,
    '\t\t\t<Properties>',
    ...properties.map((line) => `\t\t\t\t${line}`),
    '\t\t\t</Properties>',
    '\t\t</Item>',
  ].join('\n')
}

function name(value: string): string {
  return `<string name="Name">${escapeXml(value)}</string>`
}

function vector3(field: string, [x, y, z]: [number, number, number]): string {
  return `<Vector3 name="${field}"><X>${num(x)}</X><Y>${num(y)}</Y><Z>${num(z)}</Z></Vector3>`
}

/** A CFrame turned by degrees around X, Y and Z, matching three's XYZ order. */
function cframe(
  x: number,
  y: number,
  z: number,
  [rx, ry, rz]: [number, number, number],
): string {
  const a = Math.cos((rx * Math.PI) / 180)
  const b = Math.sin((rx * Math.PI) / 180)
  const c = Math.cos((ry * Math.PI) / 180)
  const d = Math.sin((ry * Math.PI) / 180)
  const e = Math.cos((rz * Math.PI) / 180)
  const f = Math.sin((rz * Math.PI) / 180)
  const m11 = c * e
  const m12 = -c * f
  const m13 = d
  const m21 = a * f + b * e * d
  const m22 = a * e - b * f * d
  const m23 = -b * c
  const m31 = b * f - a * e * d
  const m32 = b * e + a * f * d
  const m33 = a * c
  return [
    '<CoordinateFrame name="CFrame">',
    `<X>${num(x)}</X><Y>${num(y)}</Y><Z>${num(z)}</Z>`,
    `<R00>${num(m11)}</R00><R01>${num(m12)}</R01><R02>${num(m13)}</R02>`,
    `<R10>${num(m21)}</R10><R11>${num(m22)}</R11><R12>${num(m23)}</R12>`,
    `<R20>${num(m31)}</R20><R21>${num(m32)}</R21><R22>${num(m33)}</R22>`,
    '</CoordinateFrame>',
  ].join('')
}

/** Packs `#rrggbb` the way Roblox stores BrickColor: opaque 0xAARRGGBB. */
function color3uint8(hex: string): number {
  const digits = hex.replace('#', '').padEnd(6, '0').slice(0, 6)
  const red = parseInt(digits.slice(0, 2), 16) || 0
  const green = parseInt(digits.slice(2, 4), 16) || 0
  const blue = parseInt(digits.slice(4, 6), 16) || 0
  return (0xff000000 + (red << 16) + (green << 8) + blue) >>> 0
}

/** Trims float noise so the file reads like one Studio wrote. */
function num(value: number): string {
  const rounded = Math.round(value * 1000) / 1000
  return String(rounded === 0 ? 0 : rounded)
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
