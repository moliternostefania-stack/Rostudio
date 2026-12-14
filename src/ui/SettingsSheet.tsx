import { useEffect, useMemo, useState } from 'react'
import {
  BEST_MODELS,
  listModels,
  loadAiKey,
  loadUnavailableModels,
  ModelSwitchError,
  modelTags,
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

type Filter = 'all' | 'free' | 'paid' | 'preview' | 'unavailable'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'free', label: 'Free' },
  { id: 'paid', label: 'Paid' },
  { id: 'preview', label: 'Preview' },
  { id: 'unavailable', label: 'Not available' },
]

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
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [busy, setBusy] = useState<'' | 'models' | 'test'>('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  /** Models that answered 404 for this key on this device. */
  const [unavailable, setUnavailable] = useState(loadUnavailableModels)

  const choose = (next: AiSettings) => {
    setMode(next.mode)
    setModel(next.model)
    onSave(next)
    setError('')
  }

  const loadModels = async () => {
    if (key === '' || busy !== '') {
      if (key === '') setError('Save your Gemini key first.')
      return
    }
    setBusy('models')
    setError('')
    setNote('Loading models…')
    const marked = loadUnavailableModels()
    setUnavailable(marked)
    try {
      const found = await listModels(key)
      setModels(found)
      // A marked model is never chosen again: move to the first usable one.
      const usable = found.find((entry) => !marked.includes(entry.id))
      if (!found.some((entry) => entry.id === model) || marked.includes(model)) {
        if (usable) choose({ mode: 'gemini', model: usable.id })
      }
      setNote(`${found.length} models loaded.`)
    } catch (failure) {
      setNote('')
      setError(failure instanceof Error ? failure.message : 'Could not load the models.')
    } finally {
      setBusy('')
    }
  }

  // Opening Settings in Gemini mode with a key shows the live list at once.
  useEffect(() => {
    if (mode !== 'gemini' || key === '') return
    void loadModels()
    // loadModels reads the state above; the key and the mode are what change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, key])

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return models.filter((entry) => {
      if (filter === 'unavailable') {
        if (!unavailable.includes(entry.id)) return false
      } else if (filter !== 'all') {
        const tags = modelTags(entry.id)
        if (!tags.some((tag) => tag.toLowerCase() === filter)) return false
      }
      if (needle === '') return true
      return `${entry.label} ${entry.id}`.toLowerCase().includes(needle)
    })
  }, [models, query, filter, unavailable])

  const saveKey = () => {
    const next = draft.trim()
    if (next === '') return
    saveAiKey(next)
    setUnavailable(loadUnavailableModels())
    setKey(next)
    setDraft('')
    setError('')
    setNote('Key saved on this device.')
  }

  const removeKey = () => {
    saveAiKey('')
    setUnavailable([])
    setKey('')
    setError('')
    setNote('Key removed.')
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
      setUnavailable(loadUnavailableModels())
      setNote('The key and model work.')
    } catch (failure) {
      setUnavailable(loadUnavailableModels())
      // A 404 that names a working model moves the choice, so Done saves it.
      if (failure instanceof ModelSwitchError) choose({ mode: 'gemini', model: failure.model })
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

            <div className="settings-field">
              <span>AI model</span>
              <input
                type="search"
                aria-label="Search models"
                placeholder="Search by name, e.g. flash or pro"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="settings-filters" role="group" aria-label="Model filters">
              {FILTERS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={filter === entry.id}
                  onClick={() => setFilter(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>

            <ul className="model-list" role="list" aria-label="Models">
              {shown.map((entry) => {
                const gone = unavailable.includes(entry.id)
                const tags = [...modelTags(entry.id), ...(gone ? ['Not available'] : [])]
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className="model-row"
                      aria-pressed={entry.id === model}
                      disabled={gone}
                      onClick={() => choose({ mode, model: entry.id })}
                    >
                      <span className="model-name">{entry.label}</span>
                      <span className="model-id">{entry.id}</span>
                      <span className="model-tags">
                        {tags.map((tag) => (
                          <span className="model-tag" data-tag={tag} key={tag}>
                            {tag}
                          </span>
                        ))}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            {shown.length === 0 && <p className="settings-hint">No model matches that search.</p>}

            <div className="settings-row">
              <button type="button" onClick={() => void loadModels()} disabled={busy !== ''}>
                {busy === 'models' ? 'Loading…' : 'Refresh models'}
              </button>
            </div>
            <p className="settings-hint">
              Every model your key can write text with is listed. Free and Paid come from the model
              family; Google sets the real limits. A model that says it is not there is marked Not
              available and cannot be picked again with this key.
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
