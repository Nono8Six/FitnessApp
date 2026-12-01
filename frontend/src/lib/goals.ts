import { api, isRecord } from './api'
import { parse } from './router'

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

export function isGoalPayload(value: unknown): value is TrainingGoal {
  return isRecord(value) && typeof value.description === 'string' && typeof value.milestone === 'string'
    && (value.target_date === null || typeof value.target_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.target_date))
    && (value.tracking === null || isTracking(value.tracking))
    && typeof value.revision === 'number' && Number.isSafeInteger(value.revision) && value.revision >= 0
}

export function isGoal(value: unknown): value is TrainingGoal {
  return isGoalPayload(value) && value.revision > 0
}

function isAdvice(value: unknown): value is GoalAdvice {
  return isRecord(value) && typeof value.milestone === 'string'
    && (value.question === null || typeof value.question === 'string')
}

const goalUrl = (profile: string) => `/api/profiles/${encodeURIComponent(profile)}/goal`
export interface GoalObservation {
  id: string
  name: string
  day: string
  href: string
  venue: 'treadmill' | 'outdoor'
  planned_id: string | null
  status: 'done' | 'shortened'
  active_s: number
  feeling: number | null
  value?: number | null
}
export interface GoalPeriod {
  start: string
  end: string
  value: number | null
  quality: 'unconfigured' | 'observations' | 'complete' | 'partial' | 'unavailable'
  quality_note?: string | null
  incomplete_ids?: string[]
  observations: GoalObservation[]
}
interface GoalProgress {
  goal: TrainingGoal | null
  week: GoalPeriod
  month: GoalPeriod
  next_session: { week: string; day: string; name: string } | null
}
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
function isObservation(v: unknown): v is GoalObservation {
  if (!isRecord(v) || typeof v.id !== 'string' || typeof v.name !== 'string' || !isDay(v.day) || typeof v.href !== 'string') return false
  const route = parse(v.href)
  const validLink = v.venue === 'treadmill' ? route.name === 'report' && route.id === v.id
    : v.venue === 'outdoor' && route.name === 'planning' && !!route.week && route.day === v.day
  return validLink && (v.status === 'done' || v.status === 'shortened') && isNumber(v.active_s)
    && (v.feeling === null || isNumber(v.feeling)) && (v.value == null || isNumber(v.value))
    && (v.planned_id === null || typeof v.planned_id === 'string')
}
const isPeriod = (v: unknown): v is GoalPeriod => isRecord(v) && isDay(v.start) && isDay(v.end)
  && (v.value === null || isNumber(v.value)) && (v.quality_note == null || typeof v.quality_note === 'string')
  && ['unconfigured', 'observations', 'complete', 'partial', 'unavailable'].includes(String(v.quality))
  && (v.incomplete_ids === undefined || Array.isArray(v.incomplete_ids) && v.incomplete_ids.every(id => typeof id === 'string'))
  && Array.isArray(v.observations) && v.observations.every(isObservation)
const isProgress = (v: unknown): v is GoalProgress => isRecord(v) && (v.goal === null || isGoal(v.goal))
  && isPeriod(v.week) && isPeriod(v.month) && (v.next_session === null || isRecord(v.next_session)
    && isDay(v.next_session.week) && isDay(v.next_session.day) && typeof v.next_session.name === 'string')

export const readGoalProgress = (profile: string) => api(`${goalUrl(profile)}/progress`, { validate: isProgress })
export const saveGoal = (profile: string, body: TrainingGoal) =>
  api(goalUrl(profile), { method: 'PATCH', body, validate: isGoal })
export const suggestGoal = (profile: string, body: GoalDraft & { clarification?: string }) =>
  api(`${goalUrl(profile)}/suggest`, { method: 'POST', body, validate: isAdvice, timeout: 50_000 })

export interface TrendWeek { week: string; through: string; planned: number; sessions: number; active_minutes: number; observations: (GoalObservation & { partial: boolean })[] }
interface Trend { weeks: TrendWeek[]; phase: { until: string; focus: string; checkpoint?: string | null } | null }
export const readTrend = (profile: string) => api(`${goalUrl(profile)}/trend`, {
  timeout: 15000, validate: (v): v is Trend => isRecord(v) && Array.isArray(v.weeks) && v.weeks.length === 5 &&
    v.weeks.every(w => isRecord(w) && isDay(w.week) && isDay(w.through) && isNumber(w.active_minutes) && isNumber(w.sessions) && isNumber(w.planned)
      && Array.isArray(w.observations) && w.observations.every(o => isRecord(o) && typeof o.partial === 'boolean' && isObservation(o))) &&
    (v.phase === null || isRecord(v.phase) && isDay(v.phase.until) && typeof v.phase.focus === 'string' && (v.phase.checkpoint == null || typeof v.phase.checkpoint === 'string')),
})
