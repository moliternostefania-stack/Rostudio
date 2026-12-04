import { ChevronLeftIcon } from './icons'

type Props = {
  name: string
  subtitle: string
  onBack: () => void
  onPublish: () => void
}

export function TopBar({ name, subtitle, onBack, onPublish }: Props) {
  return (
    <header className="topbar">
      <button className="icon-btn" onClick={onBack} aria-label="Back to places">
        <ChevronLeftIcon size={22} />
      </button>
      <div className="project">
        <span className="project-name">{name}</span>
        <span className="project-sub">{subtitle}</span>
      </div>
      <button className="publish-btn" onClick={onPublish}>
        Publish
      </button>
    </header>
  )
}
