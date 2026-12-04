import type { Project } from '../types'
import { PlusIcon } from './icons'

type Props = {
  projects: Project[]
  onNew: () => void
  onOpen: (project: Project) => void
}

const TEMPLATE_LABEL: Record<Project['template'], string> = {
  baseplate: 'Baseplate',
}

export function HomeScreen({ projects, onNew, onOpen }: Props) {
  return (
    <div className="home">
      <header className="brand">
        <h1>Rostudio</h1>
        <p>Build places on your phone.</p>
      </header>

      <button className="newcard" onClick={onNew}>
        <span className="newcard-art" aria-hidden="true" />
        <span className="newcard-text">
          <strong>New place</strong>
          <small>Baseplate · 512 × 512 studs</small>
        </span>
        <span className="newcard-plus">
          <PlusIcon size={20} />
        </span>
      </button>

      <section className="recent">
        <h2>Recent</h2>
        {projects.length === 0 ? (
          <p className="recent-empty">No places yet. Start with a baseplate above.</p>
        ) : (
          <ul className="recent-list">
            {projects.map((project) => (
              <li key={project.id}>
                <button className="recent-item" onClick={() => onOpen(project)}>
                  <span className="recent-thumb" aria-hidden="true" />
                  <span className="newcard-text">
                    <strong>{project.name}</strong>
                    <small>
                      {TEMPLATE_LABEL[project.template]} ·{' '}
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
    </div>
  )
}
