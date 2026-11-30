import { api, isRecord } from './api'

export interface GoalDraft {
  description: string
  target_date: string | null
}

export interface TrainingGoal extends GoalDraft {
  milestone: string
  revision: number
  tracking: Tracking | null
}

export const metrics = {
  sessions: 'Nombre de séances',
  active_minutes: 'Durée active cumulée (min)',
  distance_km: 'Distance cumulée (km)',
  longest_distance_km: 'Plus longue séance (km)',
  continuous_minutes: 'Temps continu à une vitesse minimale (min)',
  observations: 'Régularité et ressenti',
}
export type Metric = keyof typeof metrics
export interface Tracking {
  metric: Metric
  period: 'week' | 'month'
  target: number | null
  min_speed_kmh: number | null
  include_shortened: boolean
  include_unplanned: boolean
}

function isTracking(v: unknown): v is Tracking {
  return isRecord(v) && typeof v.metric === 'string' && Object.hasOwn(metrics, v.metric)
    && (v.period === 'week' || v.period === 'month')
    && (v.target === null || typeof v.target === 'number' && v.target > 0)
    && (v.min_speed_kmh === null || typeof v.min_speed_kmh === 'number' && v.min_speed_kmh > 0)
    && typeof v.include_shortened === 'boolean' && typeof v.include_unplanned === 'boolean'
}

export interface GoalAdvice {
  milestone: string
  question: string | null
}

export function isGoal(value: unknown): value is TrainingGoal {
  return isRecord(value) && typeof value.description === 'string' && typeof value.milestone === 'string'
    && (value.target_date === null || typeof value.target_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.target_date))
    && (value.tracking === null || isTracking(value.tracking))
    && typeof value.revision === 'number' && Number.isSafeInteger(value.revision) && value.revision > 0
}

function isAdvice(value: unknown): value is GoalAdvice {
  return isRecord(value) && typeof value.milestone === 'string'
    && (value.question === null || typeof value.question === 'string')
}

const goalUrl = (profile: string) => `/api/profiles/${encodeURIComponent(profile)}/goal`
const isGoalOrEmpty = (value: unknown): value is TrainingGoal | null => value === null || isGoal(value)

export const readGoal = (profile: string) => api(goalUrl(profile), { validate: isGoalOrEmpty })
export const saveGoal = (profile: string, body: TrainingGoal) =>
  api(goalUrl(profile), { method: 'PATCH', body, validate: isGoal })
export const suggestGoal = (profile: string, body: GoalDraft & { clarification?: string }) =>
  api(`${goalUrl(profile)}/suggest`, { method: 'POST', body, validate: isAdvice, timeout: 50_000 })
