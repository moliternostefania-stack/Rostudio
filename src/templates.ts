import type { TemplateId } from './types'

export type TemplateSpec = {
  id: TemplateId
  label: string
  blurb: string
}

export const TEMPLATES: TemplateSpec[] = [
  { id: 'baseplate', label: 'Baseplate', blurb: '512 × 512 studs · studded' },
  { id: 'flat', label: 'Flat plate', blurb: '512 × 512 studs · smooth' },
  { id: 'empty', label: 'Empty', blurb: 'Open sky, no plate' },
]

export const TEMPLATE_LABEL: Record<TemplateId, string> = {
  baseplate: 'Baseplate',
  flat: 'Flat plate',
  empty: 'Empty',
}
