export type TemplateId = 'baseplate'

export type Project = {
  id: string
  name: string
  template: TemplateId
  updatedAt: number
}

export type Tool = 'select' | 'move' | 'rotate' | 'scale' | 'part' | 'duplicate' | 'delete'
