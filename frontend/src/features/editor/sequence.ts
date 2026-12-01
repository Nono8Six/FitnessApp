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

export function initialStep(kind: Step['kind']): Step {
  const recover = kind === 'recover'
  return { kind, sec: recover || kind === 'run' ? 60 : 300, speed: recover || kind === 'cooldown' ? 4 : 5, incline: 0 }
}
