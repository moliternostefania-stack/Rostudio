import { ChevronLeftIcon, RedoIcon, UndoIcon } from './icons'

type Props = {
  name: string
  subtitle: string
  canUndo: boolean
  canRedo: boolean
  onBack: () => void
  onUndo: () => void
  onRedo: () => void
  onPublish: () => void
}

export function TopBar({
  name,
  subtitle,
  canUndo,
  canRedo,
  onBack,
  onUndo,
  onRedo,
  onPublish,
}: Props) {
  return (
    <header className="topbar">
      <button className="icon-btn" onClick={onBack} aria-label="Back to places">
        <ChevronLeftIcon size={22} />
      </button>
      <div className="project">
        <span className="project-name">{name}</span>
        <span className="project-sub">{subtitle}</span>
      </div>
      <button
        className="icon-btn history-btn"
        onClick={onUndo}
        disabled={!canUndo}
        aria-label="Undo"
      >
        <UndoIcon size={20} />
      </button>
      <button
        className="icon-btn history-btn"
        onClick={onRedo}
        disabled={!canRedo}
        aria-label="Redo"
      >
        <RedoIcon size={20} />
      </button>
      <button className="publish-btn" onClick={onPublish}>
        Publish
      </button>
    </header>
  )
}
