import { useState } from 'react'
import { askStudioAi, loadAiKey, saveAiKey } from '../ai'
import { SCRIPT_LABEL } from '../scripts'
import type { Part, ScriptItem } from '../types'
import { CloseIcon } from './icons'

type Props = {
  script: ScriptItem
  parts: Part[]
  onSave: (id: string, source: string) => void
  onClose: () => void
}

/** Code editor for one script, with the small Studio AI helper right here. */
export function ScriptSheet({ script, parts, onSave, onClose }: Props) {
  const [code, setCode] = useState(script.source ?? '')
  const [prompt, setPrompt] = useState('')
  const [key, setKey] = useState(loadAiKey)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyOpen, setKeyOpen] = useState(() => loadAiKey() === '')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const saveKey = () => {
    const next = keyDraft.trim()
    if (next === '') return
    saveAiKey(next)
    setKey(next)
    setKeyDraft('')
    setKeyOpen(false)
    setError('')
  }

  const ask = async () => {
    const task = prompt.trim()
    if (task === '' || asking) return
    if (key === '') {
      setKeyOpen(true)
      setError('Add a free Gemini API key to use Studio AI.')
      return
    }
    setAsking(true)
    setError('')
    setNote('')
    try {
      const next = await askStudioAi({ prompt: task, key, script, parts })
      setCode(next)
      onSave(script.id, next)
      setNote('Studio AI filled the script. Undo puts the old code back.')
    } catch (failure) {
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
          </div>
          <p className="ai-note">Ask in plain words. Studio AI fills the script with Luau code.</p>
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

          {keyOpen ? (
            <div className="ai-key">
              <input
                aria-label="Gemini API key"
                type="password"
                placeholder="Paste a free Gemini API key"
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    saveKey()
                  }
                }}
              />
              <div className="ai-key-actions">
                <button type="button" onClick={saveKey} disabled={keyDraft.trim() === ''}>
                  Save key
                </button>
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                  Get a free key
                </a>
              </div>
            </div>
          ) : (
            <button type="button" className="ai-change" onClick={() => setKeyOpen(true)}>
              AI key set · Change
            </button>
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
