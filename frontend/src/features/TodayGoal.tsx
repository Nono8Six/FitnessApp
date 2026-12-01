import { CalendarDays, Pencil, Target } from 'lucide-react'
import { useState } from 'react'
import { Ring } from '../components/charts'
import { CoachIcon } from '../components/Icons'
import { Disclosure, Group, Row, SectionHeader, Skeleton, Tile } from '../components/ui'
import { WorkoutError } from '../components/WorkoutSummary'
import { metrics, type GoalObservation, type GoalPeriod, type Metric, type Tracking, type TrainingGoal } from '../lib/goals'
import { href } from '../lib/router'
import { dayText, useGoalProgress } from '../lib/schedule'
import { GoalEditor } from './TrainingGoal'

const dates = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const number = new Intl.NumberFormat('fr-FR', { maximumSignificantDigits: 6 })

function measure(value: number, metric: Metric) {
  if (metric === 'sessions') return `${number.format(value)} séance${value > 1 ? 's' : ''}`
  if (metric.endsWith('_km')) return `${number.format(value)} km`
  if (value > 0 && value < 1) return `${number.format(Math.round(value * 60 * 1000) / 1000)} s`
  return `${number.format(value)} min`
}

function observationText(item: GoalObservation, metric: Metric, incomplete: boolean) {
  const facts = [dayText(item.day), item.venue === 'outdoor' ? 'Sortie déclarée' : 'Bilan tapis']
  if (item.planned_id === null) facts.push('Hors programme')
  if (item.status === 'shortened') facts.push('Écourtée')
  if (metric === 'observations') {
    facts.push(measure(item.active_s / 60, 'active_minutes'), item.feeling === null ? 'Ressenti non renseigné' : `Ressenti ${item.feeling}/10`)
  } else if (metric === 'active_minutes') facts.push(measure(item.active_s / 60, metric))
  else if (item.value != null) facts.push(measure(item.value, metric))
  if (incomplete) facts.push(item.value == null ? 'Mesure indisponible' : 'Mesure partielle')
  return facts.join(' · ')
}

function PeriodResult({ period, rule }: { period: GoalPeriod; rule: Tracking }) {
  const { value, quality, observations } = period
  const qualitative = rule.metric === 'observations'
  const incomplete = new Set(period.incomplete_ids)
  const target = rule.target === null ? null : rule.metric === 'sessions' ? number.format(rule.target) : measure(rule.target, rule.metric)
  return <>
    <div className="flex items-center gap-3 border-t border-sep px-4 py-4">
      {quality === 'complete' && value !== null && rule.target !== null &&
        <Ring value={value / rule.target} size={48} stroke={5}><Target size={18} aria-hidden className="text-accent" /></Ring>}
      <div className="min-w-0">
        <p className="text-footnote text-label-2">{rule.period === 'week' ? 'Semaine' : 'Mois'} · {dates.formatRange(new Date(period.start), new Date(period.end))}</p>
        {qualitative ? <p className="mt-1 text-title3">{metrics.observations}</p>
          : <p className="num mt-1 text-title2 font-bold">
            <span className={value === null ? 'text-label-3' : undefined}>{value === null ? '--' : measure(value, rule.metric)}</span>
            {target && <span className="font-medium text-label-2"> sur {target}</span>}
          </p>}
        {!qualitative && rule.metric !== 'sessions' && <p className="text-footnote text-label-2">
          {rule.metric === 'continuous_minutes' && rule.min_speed_kmh !== null
            ? `Plus long passage à ${number.format(rule.min_speed_kmh)} km/h ou plus` : metrics[rule.metric]}
        </p>}
        {(quality === 'partial' || quality === 'unavailable') && <p className="mt-2 text-footnote text-orange">
          {quality === 'partial' ? 'Résultat partiel.' : 'Mesure indisponible.'} {period.quality_note}
        </p>}
        {!observations.length && <p className="mt-2 text-footnote text-label-2">Aucune séance retenue sur cette période.</p>}
      </div>
    </div>
    {observations.length > 0 && <Disclosure key={period.start} defaultOpen={observations.length <= 3}
      title={qualitative ? 'Observations datées' : 'Séances retenues'}>
      {observations.map(item => <Row key={item.id} title={item.name} href={item.href}
        subtitle={observationText(item, rule.metric, incomplete.has(item.id))} />)}
    </Disclosure>}
  </>
}

export function TodayGoal({ profile, today }: { profile: string; today: string }) {
  const { state, reload } = useGoalProgress(profile, today)
  const [editing, setEditing] = useState<TrainingGoal | null>()
  const [notice, setNotice] = useState('')
  const data = state.status === 'ok' ? state.data : undefined
  const goal = data?.goal
  const next = data?.next_session
  const refresh = () => { setEditing(undefined); reload() }
  return <section aria-label="Mon objectif">
    <SectionHeader title="Mon objectif" />
    {state.status === 'error' && <WorkoutError message={state.message} retry={reload} />}
    {state.status === 'loading' && <Skeleton label="Chargement de l’objectif" />}
    {data && <Group>
      <Row leading={<Tile><Target size={18} aria-hidden /></Tile>}
        title={goal ? <span className="font-semibold">{goal.description}</span> : 'Définir mon objectif avec le coach'}
        subtitle={goal ? <>{goal.milestone}{goal.target_date && <span className="mt-1 block">Échéance le {dates.format(new Date(goal.target_date))}</span>}</>
          : 'Choisis avec lui le repère qui te permettra de suivre tes progrès.'}
        href={goal ? undefined : href.coachGoal} onClick={goal ? () => setEditing(goal) : undefined}
        trailing={goal && <Pencil size={17} aria-hidden />} chevron={!goal} />
      {!goal && <Row title="Saisir mon objectif moi-même" onClick={() => setEditing(null)} />}
      {goal && <>
        {goal.tracking ? <PeriodResult period={data[goal.tracking.period]} rule={goal.tracking} />
          : <Row title="Confirmer la règle de suivi" subtitle="Choisis la mesure et la période de ton repère." onClick={() => setEditing(goal)} />}
        {next && <Row leading={<Tile><CalendarDays size={18} aria-hidden /></Tile>} title="Ouvrir la séance prévue"
          subtitle={`${dayText(next.day, true)} · ${next.name}`} href={href.planningWeek(next.week, next.day)} />}
        {!next && goal.tracking && <Row
          leading={<Tile><CalendarDays size={18} aria-hidden /></Tile>} title="Ouvrir mon planning"
          subtitle="Aucune prochaine séance programmée." href={href.planning} />}
        <Row leading={<Tile><CoachIcon size={17} aria-hidden /></Tile>}
          title="Faire le point avec le coach" href={href.coachProgress} />
      </>}
    </Group>}
    <span role="status" className="sr-only">{notice}</span>
    {editing !== undefined && <GoalEditor profile={profile} goal={editing} close={() => setEditing(undefined)}
      reload={refresh} saved={() => { setNotice('Objectif enregistré.'); refresh() }} />}
  </section>
}
