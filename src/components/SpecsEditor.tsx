import { useState } from 'react'
import { newId } from '../lib/image'
import { presetsFor, type SpecEntry } from '../lib/metadata'
import { IconPlus, IconTrash } from './icons'

export default function SpecsEditor({
  specs,
  onChange,
  categoryKey,
  disabled,
}: {
  specs: SpecEntry[]
  onChange: (specs: SpecEntry[]) => void
  categoryKey: string
  disabled?: boolean
}) {
  const [bulk, setBulk] = useState('')
  const presets = presetsFor(categoryKey)

  const update = (id: string, patch: Partial<SpecEntry>) => {
    onChange(specs.map((spec) => (spec.id === id ? { ...spec, ...patch } : spec)))
  }

  const add = (label = '', unit = '', value = '') => {
    onChange([...specs, { id: newId('spec'), label, unit, value }])
  }

  const applyPreset = (preset: { label: string; unit?: string; value?: string }) => {
    if (specs.some((spec) => spec.label.toLowerCase() === preset.label.toLowerCase())) return
    add(preset.label, preset.unit ?? '', preset.value ?? '')
  }

  const applyBulk = () => {
    const rows = bulk
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [label, ...rest] = line.split(/[:=]/)
        return { label: label.trim(), value: rest.join(':').trim() }
      })
      .filter((row) => row.label && row.value)
    if (rows.length === 0) {
      setBulk('')
      return
    }
    onChange([
      ...specs,
      ...rows.map((row) => {
        const match = row.value.match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z°²³/%]+)$/)
        return match
          ? { id: newId('spec'), label: row.label, value: match[1], unit: match[2] }
          : { id: newId('spec'), label: row.label, value: row.value }
      }),
    ])
    setBulk('')
  }

  return (
    <div className="stack">
      {presets.length > 0 ? (
        <div className="stack-sm">
          <span className="small faint">Suggested specs for this category</span>
          <div className="chips">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="chip"
                onClick={() => applyPreset(preset)}
                disabled={disabled}
                style={{ cursor: 'pointer' }}
              >
                <IconPlus size={11} /> {preset.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {specs.length === 0 ? (
        <div className="notice">
          No technical specs yet. Specs are stored as ERC-721 trait attributes and as a structured technical record,
          which makes the passport machine readable for valuation and insurance
        </div>
      ) : (
        <div className="stack-sm">
          {specs.map((spec) => (
            <div key={spec.id} className="spec-row">
              <input
                placeholder="Label (VIN, Gross area...)"
                value={spec.label}
                disabled={disabled}
                onChange={(event) => update(spec.id, { label: event.target.value })}
              />
              <input
                placeholder="Value"
                value={spec.value}
                disabled={disabled}
                onChange={(event) => update(spec.id, { value: event.target.value })}
              />
              <div className="flex" style={{ gap: 6 }}>
                <input
                  placeholder="Unit"
                  value={spec.unit ?? ''}
                  disabled={disabled}
                  style={{ width: 72 }}
                  onChange={(event) => update(spec.id, { unit: event.target.value })}
                />
                <button
                  type="button"
                  className="copy-btn"
                  onClick={() => onChange(specs.filter((item) => item.id !== spec.id))}
                  aria-label="Remove spec"
                  disabled={disabled}
                >
                  <IconTrash size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex wrap" style={{ gap: 8 }}>
        <button type="button" className="btn btn-sm" onClick={() => add()} disabled={disabled}>
          <IconPlus size={14} /> Add spec
        </button>
      </div>

      <details>
        <summary className="small muted" style={{ cursor: 'pointer' }}>
          Paste a spec sheet instead
        </summary>
        <div className="stack-sm" style={{ marginTop: 8 }}>
          <textarea
            rows={4}
            value={bulk}
            placeholder={'One per line, for example\nVIN: WBA3A5C51DF123456\nMileage: 84500 km\nPower: 135 kW'}
            onChange={(event) => setBulk(event.target.value)}
            disabled={disabled}
          />
          <div>
            <button type="button" className="btn btn-sm" onClick={applyBulk} disabled={disabled || !bulk.trim()}>
              Import lines
            </button>
          </div>
        </div>
      </details>
    </div>
  )
}
