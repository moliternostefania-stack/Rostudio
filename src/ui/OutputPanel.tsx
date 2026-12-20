import type { OutputLine } from '../runtime/scriptRunner'
import { OutputIcon } from './icons'

export type OutputEntry = OutputLine & { id: number }

type Props = {
  entries: OutputEntry[]
  onClear: () => void
}

/** Studio's Output window: print messages and script errors from Play test. */
export function OutputPanel({ entries, onClear }: Props) {
  return (
    <div className="props output">
      <div className="prop-head output-head">
        <span>
          <span className="prop-name">Output</span>
          <span className="prop-shape">
            {entries.length === 0
              ? 'Play test scripts'
              : `${entries.length} ${entries.length === 1 ? 'line' : 'lines'}`}
          </span>
        </span>
        <button
          type="button"
          className="output-clear"
          aria-label="Clear output"
          onClick={onClear}
        >
          Clear
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="empty output-empty">
          <span className="output-empty-icon" aria-hidden="true">
            <OutputIcon size={22} />
          </span>
          <strong>No output yet.</strong>
          <span>Print messages and errors from Play test show here.</span>
        </div>
      ) : (
        <ol className="output-log" role="log" aria-label="Script output" aria-live="polite">
          {entries.map((entry) => (
            <li className="output-line" data-kind={entry.kind} key={entry.id}>
              {entry.kind === 'error' ? (
                <span className="output-text">
                  {entry.source}:{entry.line ?? 1}: {entry.text}
                </span>
              ) : (
                <>
                  <span className="output-source">{entry.source}</span>
                  <span className="output-text">{entry.text}</span>
                </>
              )}
            </li>
          ))}
        </ol>
      )}

      <p className="caption">
        Scripts run while Play test is on. Print messages and errors show here.
      </p>
    </div>
  )
}
