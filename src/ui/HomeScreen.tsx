import { useState } from 'react'
import { TEMPLATE_LABEL } from '../templates'
import type { Project, TemplateId } from '../types'
import { TemplateSheet } from './TemplateSheet'
import { PlusIcon } from './icons'

type Props = {
  projects: Project[]
  onNew: (template: TemplateId) => void
  onOpen: (project: Project) => void
}

export function HomeScreen({ projects, onNew, onOpen }: Props) {
  const [picking, setPicking] = useState(false)

  return (
    <div className="home">
      <header className="brand">
        <h1>Rostudio</h1>
        <p>Build places on your phone.</p>
      </header>

      <button className="newcard" onClick={() => setPicking(true)}>
        <span className="newcard-art" aria-hidden="true" />
        <span className="newcard-text">
          <strong>New place</strong>
          <small>Baseplate, flat or empty · 512 × 512 studs</small>
        </span>
        <span className="newcard-plus">
          <PlusIcon size={20} />
        </span>
      </button>

      <section className="recent">
        <h2>Recent</h2>
        {projects.length === 0 ? (
          <p className="recent-empty">No places yet. Start with a template above.</p>
        ) : (
          <ul className="recent-list">
            {projects.map((project) => (
              <li key={project.id}>
                <button className="recent-item" onClick={() => onOpen(project)}>
                  <span
                    className={project.thumbnail ? 'recent-thumb has-shot' : 'recent-thumb'}
                    aria-hidden="true"
                    style={
                      project.thumbnail
                        ? { backgroundImage: `url(${project.thumbnail})` }
                        : undefined
                    }
                  />
                  <span className="newcard-text">
                    <strong>{project.name}</strong>
                    <small>
                      {TEMPLATE_LABEL[project.template]} · {project.parts.length}{' '}
                      {project.parts.length === 1 ? 'part' : 'parts'} ·{' '}
                      {new Date(project.updatedAt).toLocaleDateString()}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="home-foot">Not affiliated with Roblox Corporation.</footer>

      {picking && (
        <TemplateSheet
          onPick={(template) => {
            setPicking(false)
            onNew(template)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}
