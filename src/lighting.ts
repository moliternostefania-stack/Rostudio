import type { LightingSettings } from './types'

/** Roblox Studio's default Lighting: afternoon sun, bright sky, long fog. */
export const DEFAULT_LIGHTING: LightingSettings = {
  clockTime: 14,
  brightness: 2,
  fogEnd: 720,
}

export const LIGHTING_PRESETS: { id: string; label: string; settings: LightingSettings }[] = [
  { id: 'day', label: 'Day', settings: { clockTime: 14, brightness: 2, fogEnd: 720 } },
  { id: 'sunset', label: 'Sunset', settings: { clockTime: 18.5, brightness: 1.6, fogEnd: 620 } },
  { id: 'night', label: 'Night', settings: { clockTime: 0, brightness: 0.6, fogEnd: 520 } },
]

export type SkyLook = {
  top: string
  mid: string
  low: string
  pale: string
  horizon: string
  sun: string
  sunIntensity: number
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  cloudAlpha: number
}

type Keyframe = {
  time: number
  top: string
  mid: string
  low: string
  pale: string
  horizon: string
  sun: string
  sunFactor: number
  hemiSky: string
  hemiGround: string
  hemiFactor: number
  cloudAlpha: number
}

const DAY: Omit<Keyframe, 'time'> = {
  top: '#123f7d',
  mid: '#2f74b8',
  low: '#4d90ce',
  pale: '#8bbde6',
  horizon: '#c9ddef',
  sun: '#fff6e6',
  sunFactor: 1,
  hemiSky: '#eaf5ff',
  hemiGround: '#71767e',
  hemiFactor: 1,
  cloudAlpha: 1,
}

const NIGHT: Omit<Keyframe, 'time'> = {
  top: '#081226',
  mid: '#0f1f3d',
  low: '#1a2c4d',
  pale: '#223657',
  horizon: '#24395c',
  sun: '#9fb8ff',
  sunFactor: 0.12,
  hemiSky: '#33456b',
  hemiGround: '#10141c',
  hemiFactor: 0.35,
  cloudAlpha: 0.25,
}

const KEYFRAMES: Keyframe[] = [
  { time: 0, ...NIGHT },
  {
    time: 5,
    top: '#1d2c52',
    mid: '#4a4a7a',
    low: '#b06a6a',
    pale: '#d88a72',
    horizon: '#f0a06a',
    sun: '#ffd0a0',
    sunFactor: 0.45,
    hemiSky: '#c9a8b8',
    hemiGround: '#3a3038',
    hemiFactor: 0.65,
    cloudAlpha: 0.5,
  },
  { time: 7, ...DAY },
  { time: 14, ...DAY },
  {
    time: 17,
    top: '#16457f',
    mid: '#3a78b4',
    low: '#6f9fca',
    pale: '#a8c8e0',
    horizon: '#d8e3ea',
    sun: '#fff0d0',
    sunFactor: 0.95,
    hemiSky: '#e8f2ff',
    hemiGround: '#6f737a',
    hemiFactor: 0.95,
    cloudAlpha: 1,
  },
  {
    time: 18.5,
    top: '#2a2a5c',
    mid: '#7a4a7a',
    low: '#d06a5a',
    pale: '#f08a62',
    horizon: '#ff9a5c',
    sun: '#ffb070',
    sunFactor: 0.55,
    hemiSky: '#e0b0a0',
    hemiGround: '#4a3a3a',
    hemiFactor: 0.65,
    cloudAlpha: 0.7,
  },
  {
    time: 20,
    top: '#0c1730',
    mid: '#1a2548',
    low: '#2c3058',
    pale: '#343a62',
    horizon: '#3a3a66',
    sun: '#b0b8ff',
    sunFactor: 0.22,
    hemiSky: '#4a5578',
    hemiGround: '#1a1c26',
    hemiFactor: 0.45,
    cloudAlpha: 0.35,
  },
  { time: 24, ...NIGHT },
]

/** The sky, sun and ambient colours for a time of day, matching the opening look at 14:00. */
export function skyLook(settings: LightingSettings): SkyLook {
  const time = ((settings.clockTime % 24) + 24) % 24
  let from = KEYFRAMES[0]
  let to = KEYFRAMES[KEYFRAMES.length - 1]
  for (let index = 0; index < KEYFRAMES.length - 1; index += 1) {
    if (time >= KEYFRAMES[index].time && time <= KEYFRAMES[index + 1].time) {
      from = KEYFRAMES[index]
      to = KEYFRAMES[index + 1]
      break
    }
  }
  const span = to.time - from.time || 1
  const mix = Math.min(1, Math.max(0, (time - from.time) / span))
  const colour = (a: string, b: string) => mixHex(a, b, mix)
  const number = (a: number, b: number) => a + (b - a) * mix
  return {
    top: colour(from.top, to.top),
    mid: colour(from.mid, to.mid),
    low: colour(from.low, to.low),
    pale: colour(from.pale, to.pale),
    horizon: colour(from.horizon, to.horizon),
    sun: colour(from.sun, to.sun),
    sunIntensity: number(from.sunFactor, to.sunFactor) * 2.1,
    hemiSky: colour(from.hemiSky, to.hemiSky),
    hemiGround: colour(from.hemiGround, to.hemiGround),
    hemiIntensity: number(from.hemiFactor, to.hemiFactor) * 1.15,
    cloudAlpha: number(from.cloudAlpha, to.cloudAlpha),
  }
}

function mixHex(a: string, b: string, amount: number): string {
  if (amount <= 0) return a
  if (amount >= 1) return b
  const pa = parseHex(a)
  const pb = parseHex(b)
  const channel = (index: number) =>
    Math.round(pa[index] + (pb[index] - pa[index]) * amount)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(0)}${channel(1)}${channel(2)}`
}

function parseHex(hex: string): [number, number, number] {
  const digits = hex.replace('#', '').padEnd(6, '0').slice(0, 6)
  return [
    parseInt(digits.slice(0, 2), 16) || 0,
    parseInt(digits.slice(2, 4), 16) || 0,
    parseInt(digits.slice(4, 6), 16) || 0,
  ]
}
