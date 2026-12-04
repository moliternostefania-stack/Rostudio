import { TEMPLATES } from '../templates'
import type { TemplateId } from '../types'

type Props = {
  onPick: (template: TemplateId) => void
  onClose: () => void
}

export function TemplateSheet({ onPick, onClose }: Props) {
  return (
    <div className="sheet-wrap" onClick={onClose} role="presentation">
      <section className="sheet" onClick={(event) => event.stopPropagation()}>
        <h2>New place</h2>
        <p>Pick the ground your place starts on. You can insert parts straight away.</p>
        <div className="templist">
          {TEMPLATES.map((template) => (
            <button key={template.id} className="template-item" onClick={() => onPick(template.id)}>
              <span className={`template-art ${template.id}`} aria-hidden="true" />
              <span className="newcard-text">
                <strong>{template.label}</strong>
                <small>{template.blurb}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  )
}
