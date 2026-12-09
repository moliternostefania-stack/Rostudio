import { mcpConfigJson } from '../mcp'
import type { McpSettings } from '../types'

type Props = {
  settings: McpSettings
  onChange: (settings: McpSettings) => void
}

/**
 * The MCP server this place hands to a coding tool, and the file text that
 * carries it. The settings are saved with the place; the app sends nothing.
 */
export function McpPanel({ settings, onChange }: Props) {
  return (
    <div className="props">
      <div className="prop-head">
        <span>
          <span className="prop-name">MCP server</span>
          <span className="prop-shape">For coding tools</span>
        </span>
      </div>

      <section className="prop-group">
        <h3>Server</h3>
        <label className="prop-row">
          <span className="prop-key">URL</span>
          <input
            className="prop-input mcp-field"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-label="Server URL"
            placeholder="https://your-mcp-server.example/mcp"
            value={settings.url}
            onChange={(event) => onChange({ ...settings, url: event.target.value })}
          />
        </label>
        <label className="prop-row">
          <span className="prop-key">Token</span>
          <input
            className="prop-input mcp-field"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label="Bearer token"
            placeholder="your-token"
            value={settings.token}
            onChange={(event) => onChange({ ...settings, token: event.target.value })}
          />
        </label>
      </section>

      <section className="prop-group">
        <h3>.mcp.rostudio.json</h3>
        <textarea
          className="mcp-json"
          aria-label=".mcp.rostudio.json"
          readOnly
          rows={12}
          value={mcpConfigJson(settings)}
        />
      </section>

      <p className="caption">
        These settings stay on this device with the place. Copy the file text into
        .mcp.rostudio.json for your coding tool.
      </p>
    </div>
  )
}
