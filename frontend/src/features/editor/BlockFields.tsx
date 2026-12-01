import { ChevronDown, ChevronsUpDown, Minus, Plus } from 'lucide-react'
import { useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { Menu } from '../../components/Menu'
import { Group } from '../../components/ui'
import { clock } from '../../lib/format'
import { KIND_LABEL, type Step } from '../../lib/workouts'
import { fieldText, isCycle, repeatError, seconds, withRepeat, type Entry } from './sequence'

export function MenuRow<T extends string>({ title, label, value, options, empty, field, onChange }: {
  title: string; label: string; value: T | null; options: Record<T, string>; empty?: string; field?: boolean; onChange: (value: T | null) => void
}) {
  const entries = Object.entries(options) as [T, string][]
  const display = value ? options[value] : empty
  const items = [...(empty === undefined ? [] : [{ label: empty, checked: value === null, onSelect: () => onChange(null) }, 'separator' as const]),
    ...entries.map(([key, text]) => ({ label: text, checked: value === key, onSelect: () => onChange(key) }))]
  if (field) return <Menu label={`${label} : ${display}`} items={items} align="start" className="editor-meta-field"
    button={<><span><small>{title}</small><strong>{display}</strong></span><ChevronDown size={16} aria-hidden /></>} />
  return <div className="g-row pl-4">
    <div className="row-sep flex min-h-11 items-center gap-3 pr-2">
      <span className="min-w-0 flex-1 text-body">{title}</span>
      <Menu label={`${label} : ${display}`} className="pressable -my-px flex h-11 min-w-0 items-center gap-1 rounded-[8px] px-2 text-body text-label-2 disabled:text-label-3"
        button={<><span className="truncate">{display}</span><ChevronsUpDown size={15} className="shrink-0" /></>} items={items} />
    </div>
  </div>
}

export function NumberNudges({ label, value, min, max, increment, onChange, children }: {
  label: string; value: number; min: number; max: number; increment: number; onChange: (value: number) => void; children?: ReactNode
}) {
  const adjust = (delta: number) => onChange(Math.max(min, Math.min(max, Number(((Number.isFinite(value) ? value : min) + delta).toFixed(4)))))
  return <div className="block-nudges" role="group" aria-label={label}>
    <button type="button" disabled={value <= min} aria-label={`Diminuer ${label}`} onClick={() => adjust(-increment)}><Minus size={16} aria-hidden /></button>
    {children}
    <button type="button" disabled={value >= max} aria-label={`Augmenter ${label}`} onClick={() => adjust(increment)}><Plus size={16} aria-hidden /></button>
  </div>
}

export function EditorNumberInput({ value, raw, integer, onValueChange, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: number; raw?: string; integer?: boolean; onValueChange: (value: number, text: string) => void
}) {
  const firstTap = useRef(false)
  const formatted = Number.isFinite(value) ? String(Number(value.toFixed(4))).replace('.', ',') : ''
  return <input {...props} type="text" inputMode={integer ? 'numeric' : 'decimal'} autoComplete="off" value={raw ?? formatted}
    onPointerDown={e => { firstTap.current = document.activeElement !== e.currentTarget }}
    onFocus={e => e.currentTarget.select()}
    onClick={e => { if (firstTap.current) e.currentTarget.select(); firstTap.current = false }}
    onChange={e => {
      const text = e.target.value
      const valid = integer ? /^\d+$/ : /^\d+(?:[.,]\d*)?$|^[.,]\d+$/
      const numeric = valid.test(text.trim()) ? Number(text.replace(',', '.')) : NaN
      onValueChange(Number.isFinite(numeric) ? numeric : NaN, text)
    }} />
}

function NumericControl({ label, unit, value, raw, increment, min, max, error, onChange }: {
  label: string; unit: string; value: number; raw?: string; increment: number; min: number; max: number; error?: string
  onChange: (value: number, text?: string) => void
}) {
  const errorId = useId()
  return <div className="block-parameter">
    <label className="min-w-0 flex-1 text-subhead font-semibold" htmlFor={errorId + '-input'}>{label}</label>
    <NumberNudges label={label} value={value} min={min} max={max} increment={increment} onChange={onChange}>
      <div className="block-parameter-value">
        <EditorNumberInput id={errorId + '-input'} aria-label={`${label} (${unit})`} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
          integer={unit === 'fois'} value={value} raw={raw} onValueChange={onChange} />
        <span>{unit}</span>
      </div>
    </NumberNudges>
    {error && <p id={errorId} className="w-full text-footnote text-red">{error}</p>}
  </div>
}

export function BlockFields({ entry, maxRepeat, onChange, errorAt }: { entry: Entry; maxRepeat: number; onChange: (e: Entry) => void; errorAt: (field: string) => string | undefined }) {
  if (isCycle(entry)) {
    const setCount = (n: number, raw?: string) => onChange(withRepeat(entry, n, raw))
    const countError = repeatError(entry.repeat, maxRepeat) ?? errorAt('repeat')
    const total = seconds(entry)
    return <>
      <Group><NumericControl label="Répéter" unit="fois" value={entry.repeat} raw={entry.fields.Répéter}
        increment={1} min={1} max={maxRepeat} error={countError} onChange={setCount} /></Group>
      <div className="sequence-presets" role="group" aria-label="Nombre de tours">{[2, 3, 4, 6].map(n =>
        <button key={n} type="button" disabled={n > maxRepeat} aria-pressed={entry.repeat === n} onClick={() => setCount(n)}>{n} ×</button>)}</div>
      <ol className="mt-4">{entry.steps.map(({ key, step }, i) => <li key={key} className="cycle-readout"><span>{i + 1}. {KIND_LABEL[step.kind]}</span>
        <strong className="num text-time">{Number.isFinite(step.sec) ? clock(step.sec) : '—'}</strong></li>)}</ol>
      <div className="cycle-readout border-t border-sep"><span>Durée de la répétition</span><strong className="num text-time">{Number.isFinite(total) && total > 0 && !countError ? clock(total) : '—'}</strong></div>
    </>
  }
  const { step, fields } = entry
  const set = (key: 'sec' | 'speed' | 'incline', label: string, n: number, raw?: string) => {
    const updated = { ...step, [key]: n }
    if (key === 'speed') updated.movement = null
    onChange({ ...entry, step: updated, fields: fieldText(fields, label, raw) })
  }
  return <>
    <Group>
      <MenuRow<Step['kind']> title="Type" label="Type de bloc" value={step.kind} options={KIND_LABEL}
        onChange={kind => kind && onChange({ ...entry, step: { ...step, kind, movement: null } })} />
      <NumericControl label="Durée" unit="min" value={step.sec / 60} raw={fields.Durée} increment={0.5} min={0.5} max={60}
        error={errorAt('sec')} onChange={(v, raw) => set('sec', 'Durée', Number((v * 60).toFixed(4)), raw)} />
      <div className="sequence-presets pb-3" role="group" aria-label="Durées rapides">{[30, 60, 120, 300].map(sec =>
        <button type="button" key={sec} aria-pressed={step.sec === sec} onClick={() => set('sec', 'Durée', sec)}>{sec === 30 ? '30 s' : sec / 60 + ' min'}</button>)}</div>
    </Group>
    <Group className="mt-3">
      <NumericControl label="Vitesse" unit="km/h" value={step.speed} raw={fields.Vitesse} min={1} max={16} increment={0.5}
        error={errorAt('speed')} onChange={(v, raw) => set('speed', 'Vitesse', v, raw)} />
      <NumericControl label="Pente" unit="%" value={step.incline} raw={fields.Pente} min={0} max={10} increment={0.5}
        error={errorAt('incline')} onChange={(v, raw) => set('incline', 'Pente', v, raw)} />
    </Group>
  </>
}
