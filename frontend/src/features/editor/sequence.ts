import type { Item, Step } from '../../lib/workouts'

export type TextFields = Record<string, string>
export type StepEntry = { key: number; step: Step; fields: TextFields }
export type CycleEntry = { key: number; repeat: number; steps: StepEntry[]; fields: TextFields }
export type Entry = StepEntry | CycleEntry
export const isCycle = (e: Entry): e is CycleEntry => 'steps' in e
let nextKey = 0

export const stepEntry = (step: Step, fields: TextFields = {}): StepEntry => ({ key: ++nextKey, step, fields })
export const cycleEntry = (steps: StepEntry[], repeat = 3, fields: TextFields = {}): CycleEntry => ({ key: ++nextKey, repeat, steps, fields })

// Chaque étape garde sa saisie quand elle change de position. Les indices ne servent qu'au format du brouillon enregistré.
export function readEntry(item: Item, fields: TextFields = {}): Entry {
  if (!('steps' in item)) return stepEntry(item, fields)
  const steps = item.steps.map((step, index) => {
    const prefix = index + '.'
    const local = Object.entries(fields).filter(([key]) => key.startsWith(prefix)).map(([key, text]) => [key.slice(prefix.length), text])
    return stepEntry(step, Object.fromEntries(local))
  })
  return cycleEntry(steps, item.repeat, Object.fromEntries(Object.entries(fields).filter(([key]) => !key.includes('.'))))
}

export const toItem = (e: Entry): Item => isCycle(e) ? { repeat: e.repeat, steps: e.steps.map(s => s.step) } : e.step
export function toFields(e: Entry): TextFields {
  if (!isCycle(e)) return e.fields
  const fields = { ...e.fields }
  e.steps.forEach((s, index) => {
    for (const [key, text] of Object.entries(s.fields)) fields[index + '.' + key] = text
  })
  return fields
}

export const segments = (e: Entry) => isCycle(e) ? e.repeat * e.steps.length : 1
export const seconds = (e: Entry) => isCycle(e) ? e.repeat * e.steps.reduce((sum, s) => sum + s.step.sec, 0) : e.step.sec
export const tours = (cycle?: CycleEntry) => cycle && Number.isInteger(cycle.repeat) && cycle.repeat > 0 ? cycle.repeat : 1
export const reservedSegments = (entry: Entry) => isCycle(entry) ? tours(entry) * entry.steps.length : 1

export function fieldText(fields: TextFields, label: string, raw?: string) {
  const next = { ...fields }
  if (raw === undefined) delete next[label]
  else next[label] = raw
  return next
}

export const withRepeat = (cycle: CycleEntry, repeat: number, raw?: string): CycleEntry =>
  ({ ...cycle, repeat, fields: fieldText(cycle.fields, 'Répéter', raw) })

export function repeatError(repeat: number, max: number) {
  if (!Number.isInteger(repeat) || repeat < 1) return 'Saisissez un nombre entier à partir de 1.'
  if (repeat > max) return `Cette répétition peut compter jusqu’à ${max} tour${max > 1 ? 's' : ''} (120 segments par séance).`
}

// L’index désigne un intervalle dans la liste telle qu’elle apparaît avant le dépôt.
export type Place = { parent: number | null; index: number }
export function moveEntry(entries: Entry[], key: number, to: Place): { entries: Entry[]; error?: string } {
  const cycles = entries.filter(isCycle)
  const source = cycles.find(c => c.steps.some(s => s.key === key))
  const target = cycles.find(c => c.key === to.parent)
  const original = source?.steps ?? entries
  const from = original.findIndex(e => e.key === key)
  const entry = original[from]
  const destination = target?.steps ?? entries
  if (!entry || (to.parent !== null && !target) || !Number.isInteger(to.index) || to.index < 0 || to.index > destination.length) {
    return { entries, error: 'Cette position n’est plus disponible.' }
  }
  if (target && isCycle(entry)) return { entries, error: 'Une répétition se déplace dans la séance.' }
  const growth = tours(target) - tours(source)
  if (growth > 0 && entries.reduce((sum, e) => sum + reservedSegments(e), 0) + growth > 120) {
    return { entries, error: 'Ce déplacement dépasserait 120 segments.' }
  }
  const sameList = source === target
  if (sameList && (to.index === from || to.index === from + 1)) return { entries }

  // Insérer et retirer à partir des indices d’origine évite les décalages, même
  // lorsque sortir la dernière étape fait disparaître son cycle.
  function relocate<T extends Entry>(siblings: T[], parent: number | null, moving: T): T[] {
    const next = [...siblings]
    if (parent === (source?.key ?? null)) next.splice(from, 1)
    if (parent === to.parent) next.splice(to.index - (sameList && from < to.index ? 1 : 0), 0, moving)
    return next
  }
  const root = relocate(entries, null, entry)
  if (isCycle(entry)) return { entries: root }
  return { entries: root.flatMap(e => {
    if (!isCycle(e) || (e !== source && e !== target)) return [e]
    const steps = relocate(e.steps, e.key, entry)
    return steps.length ? [{ ...e, steps }] : []
  }) }
}

export function initialStep(kind: Step['kind']): Step {
  const recover = kind === 'recover'
  return { kind, sec: recover || kind === 'run' ? 60 : 300, speed: recover || kind === 'cooldown' ? 4 : 5, incline: 0 }
}
