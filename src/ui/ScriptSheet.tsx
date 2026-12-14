import { useState } from 'react'
import { askStudioAi, loadAiKey, localScript, ModelSwitchError, type AiSettings } from '../ai'
import { SCRIPT_LABEL } from '../scripts'
import type { Part, ScriptItem } from '../types'
import { GearIcon, CloseIcon } from './icons'

type Props = {
  script: ScriptItem
  parts: Part[]
  /** Which helper writes the code, and which model when a key is used. */
  settings: AiSettings
  onSave: (id: string, source: string) => void
  onOpenSettings: () => void
  /** Gemini named a working model after a 404; the app takes it as the choice. */
  onModelSwitch: (model: string) => void
  onClose: () => void
}

/** Code editor for one script, with the small Studio AI helper right here. */
export function ScriptSheet({
  script,
  parts,
  settings,
  onSave,
  onOpenSettings,
  onModelSwitch,
  onClose,
}: Props) {
  const [code, setCode] = useState(script.source ?? '')
  const [prompt, setPrompt] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const onDevice = settings.mode === 'device'

  const ask = async () => {
    const task = prompt.trim()
    if (task === '' || asking) return
    if (!onDevice && loadAiKey() === '') {
      setError('Add your Gemini key in AI settings, or pick On this device.')
      return
    }
    const askedModel = settings.model
    let used = askedModel
    setAsking(true)
    setError('')
    setNote('')
    try {
      const next = onDevice
        ? localScript(task, script, parts)
        : await askStudioAi({
            prompt: task,
            key: loadAiKey(),
            model: settings.model,
            script,
            parts,
            onSwitch: (model) => {
              used = model
              onModelSwitch(model)
            },
          })
      setCode(next)
      onSave(script.id, next)
      setNote(
        onDevice
          ? 'Studio AI filled the script on this device. Undo puts the old code back.'
          : used === askedModel
            ? 'Studio AI filled the script. Undo puts the old code back.'
            : `Studio AI used ${used}, because the other model was busy. Undo puts the old code back.`,
      )
    } catch (failure) {
      if (failure instanceof ModelSwitchError) onModelSwitch(failure.model)
      setError(failure instanceof Error ? failure.message : 'The AI call failed. Try again.')
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="sheet-wrap">
      <div
        className="sheet scriptsheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Script editor: ${script.name}`}
      >
        <div className="scriptsheet-head">
          <div>
            <h2>{script.name}</h2>
            <p>
              {SCRIPT_LABEL[script.kind]} · code is saved with this place
            </p>
          </div>
          <button className="icon-btn" aria-label="Close script" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        <label className="scriptlabel" htmlFor="script-code">
          Script code
        </label>
        <textarea
          id="script-code"
          className="code-editor"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />

        <div className="ai-box">
          <div className="ai-head">
            <span className="ai-dot" aria-hidden="true">
              AI
            </span>
            <strong>Studio AI</strong>
            <button
              type="button"
              className="ai-settings"
              aria-label="AI settings"
              onClick={onOpenSettings}
            >
              <GearIcon size={15} />
              {onDevice ? 'On this device' : settings.model}
            </button>
          </div>
          <p className="ai-note">
            {onDevice
              ? 'Ask in plain words. The helper on this device fills the script and needs no key.'
              : 'Ask in plain words. Gemini fills the script with Luau code.'}
          </p>
          <div className="ai-ask">
            <input
              aria-label="Ask Studio AI"
              placeholder="e.g. spin this part"
              value={prompt}
              maxLength={400}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void ask()
                }
              }}
            />
            <button
              type="button"
              className="ai-do"
              onClick={() => void ask()}
              disabled={asking || prompt.trim() === ''}
            >
              {asking ? 'Working…' : 'Do it'}
            </button>
          </div>

          {error !== '' && (
            <p className="sheet-note sheet-note-error" role="alert">
              {error}
            </p>
          )}
          {note !== '' && (
            <p className="sheet-note" role="status">
              {note}
            </p>
          )}
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onSave(script.id, code)
              onClose()
            }}
          >
            Save script
          </button>
        </div>
      </div>
    </div>
  )
}
