import { ArrowRight, Bluetooth, CalendarDays, FlaskConical } from 'lucide-react'
import { ProgrammeMini } from '../components/charts'
import { RunIcon } from '../components/Icons'
import { Page } from '../components/Shell'
import { Group, Row, SectionHeader, StatGrid, Tile } from '../components/ui'
import { WeightLink, WorkoutError, WorkoutLoading, workoutStats } from '../components/WorkoutSummary'
import { useToday } from '../lib/date'
import { courseTest, courseTestUrl } from '../lib/environment'
import { href } from '../lib/router'
import { dayText, useGoalProgress, useSchedule, weekStart } from '../lib/schedule'
import { useLibrary } from '../lib/workouts'
import { StartButton } from './Direct'
import { RecordingRows } from './Reports'
import { TodayGoal } from './TodayGoal'

export function Today({ profile }: { profile: string }) {
  const today = useToday()
  const { state, reload } = useLibrary(profile)
  const progress = useGoalProgress(profile, today)
  const planning = useSchedule(profile)
  const week = planning.state.status === 'ok' ? planning.state.data : undefined
  const planned = week?.plan?.sessions.find(item => item.day === week.today)
  const next = (progress.state.status === 'ok' ? progress.state.data.next_session : null) ?? week?.plan?.sessions.find(item => item.status === 'planned')
  const manual = state.status === 'ok' ? state.data.workouts.find(w => w.id === state.data.selected_id) : undefined
  const selected = planned ? planned.status === 'planned' ? planned.workout : null : manual
  const sessionLink = planned?.status === 'in_progress' ? href.direct
    : planned?.report ? href.report(planned.report.id) : planned ? href.planning
    : selected ? href.workout(selected.id) : next ? href.planningWeek(weekStart(next.day), next.day) : href.library
  const sessionAction = planned?.status === 'in_progress' ? 'Revenir au Direct'
    : planned?.report ? 'Voir le bilan' : planned ? 'Voir dans le planning' : selected ? 'Voir les détails' : next ? 'Voir dans le planning' : 'Choisir une séance'
  const heading = planned ? {
    planned: 'Prévue aujourd’hui', in_progress: 'Séance en cours', done: 'Séance terminée',
    shortened: 'Séance écourtée', missed: 'Séance manquée',
  }[planned.status] : selected ? 'Séance libre choisie' : next ? 'Prochaine séance' : 'Séance du jour'
  return <Page title="Aujourd’hui" subtitle={today}>
    <div className="today-layout">
      <section aria-label={heading}>
        {planning.state.status === 'loading' || !planned && state.status === 'loading' ? <WorkoutLoading />
          : planning.state.status === 'error' ? <WorkoutError message={planning.state.message} retry={planning.reload} />
          : !planned && state.status === 'error' ? <WorkoutError message={state.message} retry={reload} />
          : <>
            <div className="today-session">
              <div className="today-cover">
                <h2 className="flex items-center gap-2 text-footnote font-semibold"><RunIcon size={20} className="text-accent" />{heading}</h2>
                <div className="today-cover-content">
                  <h3>{planned?.name ?? selected?.name ?? next?.name ?? 'Aucune séance prévue aujourd’hui'}</h3>
                  {!planned && next && <a className="inline-flex min-h-11 items-center gap-2 text-subhead font-semibold text-accent"
                    href={href.planningWeek(weekStart(next.day), next.day)}><CalendarDays size={16} />{dayText(next.day, true)}{selected ? ' · ' + next.name : ''}</a>}
                  <div className="today-actions">
                    {selected && <StartButton profile={profile} workout={selected} />}
                    <a href={sessionLink} className={selected ? 'today-detail-link' : 'today-choose'}>
                      {sessionAction}<ArrowRight size={17} aria-hidden />
                    </a>
                  </div>
                </div>
              </div>
              {selected && <div className="today-programme">
                <SectionHeader title="Programme" action={planned ? undefined : 'Changer'} href={href.myWorkouts} />
                <StatGrid stats={workoutStats(selected.summary)} compact />
                <ProgrammeMini blocks={selected.blocks} height={38} className="mt-3" />
              </div>}
            </div>
            {selected && selected.summary.energy.weight_kg === null && <WeightLink className="mt-3" />}
          </>}
      </section>
      <div className="grid min-w-0 content-start gap-7">
        <TodayGoal profile={profile} today={today} progress={progress} />
        <section aria-label="Planning">
          <SectionHeader title="Planning" />
          <Group><Row href={href.planning} leading={<Tile><CalendarDays size={18} aria-hidden /></Tile>}
              title={week?.plan ? 'Cette semaine' : 'Mon planning'}
              subtitle={planning.state.status !== 'ok' ? undefined : next ? `${dayText(next.day, true)} · ${next.name}`
                : week?.plan ? 'Voir les séances et leur suivi' : 'Préparer ma semaine avec le coach'} /></Group>
        </section>
        <section aria-label="Dernier bilan">
          <SectionHeader title="Dernier bilan" action="Voir tout" href={href.recordings} />
          <RecordingRows profile={profile} latest />
        </section>
        <section aria-label="Tapis">
          <SectionHeader title="Tapis" />
          <Group>
            <Row href={href.treadmill} leading={<Tile><Bluetooth size={19} /></Tile>} title="Réglages du RUN500" />
            <Row href={courseTestUrl} leading={<Tile color="var(--color-label-2)"><FlaskConical size={18} /></Tile>} title="Tester le mode course" subtitle="Simulation sans tapis ni bilan réel" />
            {courseTest && <Row title="Quitter le test" href="/#/" />}
          </Group>
        </section>
      </div>
    </div>
  </Page>
}
