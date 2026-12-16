import { LIGHTING_PRESETS } from '../lighting'
import type { LightingSettings } from '../types'
import { SunIcon } from './icons'

type Props = {
  settings: LightingSettings
  onChange: (next: LightingSettings) => void
}

function clockLabel(value: number): string {
  const hours = Math.floor(value) % 24
  const minutes = Math.round((value - Math.floor(value)) * 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function sameLighting(a: LightingSettings, b: LightingSettings): boolean {
  return (
    a.clockTime === b.clockTime && a.brightness === b.brightness && a.fogEnd === b.fogEnd
  )
}

/** Studio's Lighting service: time of day, brightness and fog distance. */
export function LightingPanel({ settings, onChange }: Props) {
  const set = (patch: Partial<LightingSettings>) => onChange({ ...settings, ...patch })

  return (
    <div className="props lighting">
      <div className="prop-head">
        <span className="prop-swatch lighting-swatch">
          <SunIcon size={20} />
        </span>
        <span>
          <span className="prop-name">Lighting</span>
          <span className="prop-shape">Sky · sun · fog</span>
        </span>
      </div>

      <section className="prop-group">
        <h3>Presets</h3>
        <div className="materials">
          {LIGHTING_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className="material"
              aria-pressed={sameLighting(settings, preset.settings)}
              onClick={() => onChange({ ...preset.settings })}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </section>

      <section className="prop-group">
        <h3>Time of day</h3>
        <div className="prop-row">
          <span className="prop-key">ClockTime</span>
          <span className="prop-val">{clockLabel(settings.clockTime)}</span>
        </div>
        <input
          className="prop-slider"
          type="range"
          aria-label="ClockTime"
          min={0}
          max={24}
          step={0.5}
          value={settings.clockTime}
          onChange={(event) => set({ clockTime: Number(event.target.value) })}
        />
      </section>

      <section className="prop-group">
        <h3>Brightness</h3>
        <div className="prop-row">
          <span className="prop-key">Brightness</span>
          <span className="prop-val">{settings.brightness.toFixed(1)}</span>
        </div>
        <input
          className="prop-slider"
          type="range"
          aria-label="Brightness"
          min={0.2}
          max={3}
          step={0.1}
          value={settings.brightness}
          onChange={(event) => set({ brightness: Number(event.target.value) })}
        />
      </section>

      <section className="prop-group">
        <h3>Fog distance</h3>
        <div className="prop-row">
          <span className="prop-key">FogEnd</span>
          <span className="prop-val">{Math.round(settings.fogEnd)} studs</span>
        </div>
        <input
          className="prop-slider"
          type="range"
          aria-label="Fog distance"
          min={200}
          max={1200}
          step={20}
          value={settings.fogEnd}
          onChange={(event) => set({ fogEnd: Number(event.target.value) })}
        />
      </section>

      <p className="caption">
        Lighting saves with the place and exports as the Lighting service in .rbxlx.
      </p>
    </div>
  )
}
