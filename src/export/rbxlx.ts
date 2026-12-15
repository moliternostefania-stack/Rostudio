import { PLATE_SIZE } from '../parts'
import type { Part, PartMaterial, PartShape, Project } from '../types'

/** Roblox's classic baseplate is 512 × 16 × 512 studs, matching the viewport. */
const PLATE_HEIGHT = 16

/** `Enum.PartType` for each shape this studio can make. */
const SHAPE_TOKEN: Record<PartShape, number> = {
  sphere: 0,
  block: 1,
  cylinder: 2,
  wedge: 3,
  cornerWedge: 4,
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
  return item(
    referent,
    [
      name(part.name),
      cframe(part.position[0], part.position[1], part.position[2], yaw),
      vector3('size', part.size),
      `<Color3uint8 name="Color3uint8">${color3uint8(part.color)}</Color3uint8>`,
      `<token name="shape">${SHAPE_TOKEN[part.shape]}</token>`,
      `<token name="Material">${MATERIAL_TOKEN[part.material]}</token>`,
      `<float name="Transparency">${MATERIAL_TRANSPARENCY[part.material] ?? '0'}</float>`,
      '<bool name="Anchored">true</bool>',
    ],
  )
}

function baseplateItem(referent: number): string {
  return item(
    referent,
    [
      name('Baseplate'),
      cframe(0, -PLATE_HEIGHT / 2, 0, 0),
      vector3('size', [PLATE_SIZE, PLATE_HEIGHT, PLATE_SIZE]),
      `<Color3uint8 name="Color3uint8">${color3uint8('#a3a2a5')}</Color3uint8>`,
      `<token name="Material">${SMOOTH_PLASTIC}</token>`,
      `<token name="TopSurface">${STUDS}</token>`,
      '<bool name="Anchored">true</bool>',
    ],
  )
}

function item(referent: number, properties: string[]): string {
  return [
    `\t\t<Item class="Part" referent="RBX${referent}">`,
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

/** A CFrame turned by `yaw` degrees around the vertical axis. */
function cframe(x: number, y: number, z: number, yaw: number): string {
  const radians = (yaw * Math.PI) / 180
  const cos = num(Math.cos(radians))
  const sin = num(Math.sin(radians))
  // The negated sine keeps the turn's direction the same as in the viewport.
  const turned = sin === '0' ? '0' : `-${sin}`
  return [
    '<CoordinateFrame name="CFrame">',
    `<X>${num(x)}</X><Y>${num(y)}</Y><Z>${num(z)}</Z>`,
    `<R00>${cos}</R00><R01>0</R01><R02>${sin}</R02>`,
    '<R10>0</R10><R11>1</R11><R12>0</R12>',
    `<R20>${turned}</R20><R21>0</R21><R22>${cos}</R22>`,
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
