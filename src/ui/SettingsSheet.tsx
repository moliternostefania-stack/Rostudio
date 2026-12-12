import { useState } from 'react'
import {
  BEST_MODELS,
  listModels,
  loadAiKey,
  saveAiKey,
  testAiKey,
  type AiModel,
  type AiSettings,
} from '../ai'
import { CloseIcon } from './icons'

type Props = {
  settings: AiSettings
  onSave: (next: AiSettings) => void
  onClose: () => void
}

/**
 * The AI settings: which helper writes the code, the free key, and the model.
 * The key stays on this device and is never saved with a place.
 */
export function SettingsSheet({ settings, onSave, onClose }: Props) {
  const [mode, setMode] = useState<AiSettings['mode']>(settings.mode)
  const [model, setModel] = useState(settings.model)
  const [key, setKey] = useState(loadAiKey)
  const [draft, setDraft] = useState('')
  const [models, setModels] = useState<AiModel[]>(BEST_MODELS)
  const [busy, setBusy] = useState<'' | 'models' | 'test'>('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const choose = (next: AiSettings) => {
    setMode(next.mode)
    setModel(next.model)
    onSave(next)
    setError('')
    setNote('')
  }

  const saveKey = () => {
    const next = draft.trim()
    if (next === '') return
    saveAiKey(next)
    setKey(next)
    setDraft('')
    setError('')
    setNote('Key saved on this device.')
  }

  const removeKey = () => {
    saveAiKey('')
    setKey('')
    setError('')
    setNote('Key removed.')
  }

  const loadModels = async () => {
    if (key === '' || busy !== '') {
      setError('Save your Gemini key first.')
      return
    }
    setBusy('models')
    setError('')
    setNote('')
    try {
      const found = await listModels(key)
      setModels(found)
      if (!found.some((entry) => entry.id === model)) choose({ mode: 'gemini', model: found[0].id })
      setNote(`${found.length} models loaded.`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load the models.')
    } finally {
      setBusy('')
    }
  }

  const checkKey = async () => {
    if (key === '' || busy !== '') {
      setError('Save your Gemini key first.')
      return
    }
    setBusy('test')
    setError('')
    setNote('')
    try {
      await testAiKey(key, model)
      setNote('The key and model work.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The key test failed.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="sheet-wrap">
      <div className="sheet settings" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="scriptsheet-head">
          <div>
            <h2>Settings</h2>
            <p>Studio AI writes script code and builds parts from your words.</p>
          </div>
          <button className="icon-btn" aria-label="Close settings" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="settings-mode" role="group" aria-label="AI helper">
          <button
            type="button"
            aria-pressed={mode === 'device'}
            onClick={() => choose({ mode: 'device', model })}
          >
            On this device
          </button>
          <button
            type="button"
            aria-pressed={mode === 'gemini'}
            onClick={() => choose({ mode: 'gemini', model })}
          >
            Gemini
          </button>
        </div>

        {mode === 'device' ? (
          <p className="settings-hint">
            The small helper on this device needs no key and no internet. It fills scripts from
            ready-made Luau patterns and builds parts from your words.
          </p>
        ) : (
          <>
            <p className="settings-hint">
              Gemini writes free-form code and can use every model. You need your own free key from
              Google AI Studio. The key stays on this device.
            </p>

            <label className="settings-field">
              <span>Gemini API key</span>
              <input
                type="password"
                aria-label="Gemini API key"
                placeholder={key === '' ? 'Paste a free Gemini API key' : 'Key saved · paste a new one'}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    saveKey()
                  }
                }}
              />
            </label>
            <div className="settings-row">
              <button
                type="button"
                className="primary"
                onClick={saveKey}
                disabled={draft.trim() === ''}
              >
                Save key
              </button>
              {key !== '' && (
                <button type="button" onClick={removeKey}>
                  Remove key
                </button>
              )}
              <button type="button" onClick={() => void checkKey()} disabled={busy !== ''}>
                {busy === 'test' ? 'Testing…' : 'Test key'}
              </button>
            </div>
            <p className="settings-hint">
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                Get a free key in Google AI Studio
              </a>
            </p>

            <label className="settings-field">
              <span>AI model</span>
              <select
                aria-label="AI model"
                value={model}
                onChange={(event) => choose({ mode, model: event.target.value })}
              >
                {models.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="settings-row">
              <button type="button" onClick={() => void loadModels()} disabled={busy !== ''}>
                {busy === 'models' ? 'Loading…' : 'Load models from Gemini'}
              </button>
            </div>
            <p className="settings-hint">
              Load models lists every model your key can write text with, so the picker always
              offers the newest ones.
            </p>
          </>
        )}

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

        <div className="sheet-actions">
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
