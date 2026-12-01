import { CalendarDays, Pencil, Target } from 'lucide-react'
import { useState } from 'react'
import { Ring } from '../components/charts'
import { CoachIcon } from '../components/Icons'
import { Disclosure, Group, Row, SectionHeader, Skeleton, Tile } from '../components/ui'
import { WorkoutError } from '../components/WorkoutSummary'
import { metrics, type GoalObservation, type GoalPeriod, type Metric, type Tracking, type TrainingGoal } from '../lib/goals'
import { href } from '../lib/router'
import { dayText, useGoalProgress, useTrend } from '../lib/schedule'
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

function WeeklyTrend({ profile, today }: { profile: string; today: string }) {
  const { state, reload } = useTrend(profile, today)
  if (state.status === 'error') return <WorkoutError message={state.message} retry={reload} />
  if (state.status === 'loading') return <Skeleton label="Chargement des cinq semaines" />
  const { weeks, phase } = state.data
  const peak = Math.max(1, ...weeks.map(w => w.active_minutes))
  return <div className="px-4 pb-4">
    {phase && <div className="mb-3 border-l-2 border-accent pl-3"><p className="text-headline">{phase.focus}</p>
      <p className="text-footnote text-label-2">Point d’étape le {dayText(phase.until)}{phase.checkpoint && ` · ${phase.checkpoint}`}</p></div>}
    {weeks.slice().reverse().map(w => {
      const known = w.observations.filter(o => o.value != null).sort((a, b) => b.value! - a.value!)
      const feelings = w.observations.flatMap(o => o.feeling === null ? [] : [o.feeling])
      return <details key={w.week} className="border-t border-sep py-1">
        <summary className="cursor-pointer py-2 text-subhead"><strong>Semaine du {dayText(w.week)}</strong>
          <span className="num float-right text-time">{number.format(w.active_minutes)} min</span>
          <span aria-hidden className="my-1.5 block h-1 rounded bg-fill-3"><span className="block h-full rounded bg-time" style={{ width: `${100 * w.active_minutes / peak}%` }} /></span>
          <span className="text-footnote text-label-2">{w.sessions} réalisée{w.sessions > 1 ? 's' : ''} · {w.planned} prévue{w.planned > 1 ? 's' : ''}</span></summary>
        {w.sessions ? <><p className="text-footnote text-label-2">Plus longue distance connue · {known.length
          ? <a href={known[0].href} className="font-semibold text-accent underline" aria-label={`Voir ${known[0].name}, ${number.format(known[0].value!)} km`}>{number.format(known[0].value!)} km</a>
          : 'indisponible'}
          {known.length > 0 && (known.length < w.sessions || known.some(o => o.partial)) && ' (données partielles)'}<br />
          Ressenti moyen · {feelings.length ? `${(feelings.reduce((a, b) => a + b, 0) / feelings.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}/10 sur ${feelings.length} avis` : 'non renseigné'}</p>
          {w.observations.map(o => <Row key={o.id} title={o.name} subtitle={observationText(o, 'observations', false)} href={o.href} />)}</>
          : <p className="pb-2 text-footnote text-label-2">Aucune séance enregistrée cette semaine.</p>}
      </details>
    })}
  </div>
}

export function TodayGoal({ profile, today, progress }: { profile: string; today: string; progress: ReturnType<typeof useGoalProgress> }) {
  const { state, reload } = progress
  const [trendOpen, setTrendOpen] = useState(false)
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
    {data && <Disclosure title="Ma progression sur cinq semaines" className="mt-3" onToggle={setTrendOpen}>
      {trendOpen && <WeeklyTrend profile={profile} today={today} />}</Disclosure>}
    <span role="status" className="sr-only">{notice}</span>
    {editing !== undefined && <GoalEditor profile={profile} goal={editing} close={() => setEditing(undefined)}
      reload={refresh} saved={() => { setNotice('Objectif enregistré.'); refresh() }} />}
  </section>
}
