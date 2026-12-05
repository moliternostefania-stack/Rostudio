import { useState } from 'react'
import { placeFileName, placeToRbxlx } from '../export/rbxlx'
import { savePlaceFile } from '../export/savePlace'
import { TEMPLATE_LABEL } from '../templates'
import type { Project } from '../types'

type Props = {
  project: Project
  onClose: () => void
}

type Status = 'idle' | 'working' | 'done' | 'error'

export function PublishSheet({ project, onClose }: Props) {
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState('')

  const exportPlace = async () => {
    setStatus('working')
    setMessage('')
    try {
      const fileName = placeFileName(project)
      await savePlaceFile(fileName, placeToRbxlx(project))
      setStatus('done')
      setMessage(`Exported ${fileName}`)
    } catch (error) {
      setStatus('error')
      setMessage(error instanceof Error ? error.message : 'Could not export the place file.')
    }
  }

  const partCount = project.parts.length
  const materials = [...new Set(project.parts.map((part) => part.material))]

  return (
    <div className="sheet-wrap" onClick={onClose} role="presentation">
      <section className="sheet" onClick={(event) => event.stopPropagation()}>
        <h2>Take your place to Roblox</h2>
        {project.thumbnail && (
          <img className="sheet-thumb" src={project.thumbnail} alt={`${project.name} preview`} />
        )}
        <p>
          Export a .rbxlx place file and open it in Roblox Studio on a computer (File → Open). Your{' '}
          {TEMPLATE_LABEL[project.template].toLowerCase()} template
          {partCount === 0 ? ' and edits' : ` and ${partCount} ${partCount === 1 ? 'part' : 'parts'}`}{' '}
          keep their shape, size, colour, rotation and material.
        </p>
        {materials.length > 0 && (
          <p className="sheet-note">
            Materials in the file: {materials.join(', ')}.
          </p>
        )}
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            Close
          </button>
          <button className="btn primary" onClick={exportPlace} disabled={status === 'working'}>
            {status === 'working' ? 'Exporting…' : 'Export .rbxlx'}
          </button>
        </div>
        {message && (
          <p className={status === 'error' ? 'sheet-note sheet-note-error' : 'sheet-note'} role="status">
            {message}
          </p>
        )}
        <p className="sheet-note">
          Publishing straight to Roblox needs a Roblox sign-in, which is not connected yet.
        </p>
      </section>
    </div>
  )
}
