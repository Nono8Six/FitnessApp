import { Bookmark, BookmarkCheck, Check, ChevronRight, ClipboardList, History, Pencil, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Page } from '../components/Shell'
import { Button, Group, Row, Sheet, Tile } from '../components/ui'
import { useWorkoutActions, WorkoutMenu } from '../components/WorkoutActions'
import { WorkoutError, WorkoutLoading, WorkoutSummary } from '../components/WorkoutSummary'
import { errorMessage } from '../lib/api'
import { href, navigate } from '../lib/router'
import { GOAL_SHORT, LEVELS, readVersions, useLibrary, type LoadState, type Workout as WorkoutData } from '../lib/workouts'
import { StartButton } from './Direct'

const shortDate = (value: string) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

export function Workout({ profile, id, requestedVersion }: { profile: string; id: string; requestedVersion?: number }) {
  const { state, reload } = useLibrary(profile)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<LoadState<WorkoutData[]>>({ status: 'loading' })
  const [retry, setRetry] = useState(0)
  const source = state.status === 'ok' ? state.data.workouts.find(w => w.id === id) : undefined
  const selected = state.status === 'ok' && state.data.selected_id === id
  const oldVersion = !!source && !!requestedVersion && requestedVersion !== source.version
  const needHistory = historyOpen || oldVersion
  const actions = useWorkoutActions(profile, () => navigate(href.today), () => navigate(href.myWorkouts))
  useEffect(() => {
    if (!needHistory) return
    let active = true
    setHistory({ status: 'loading' })
    readVersions(profile, id).then(data => { if (active) setHistory({ status: 'ok', data }) })
      .catch(e => { if (active) setHistory({ status: 'error', message: errorMessage(e) }) })
    return () => { active = false }
  }, [profile, id, needHistory, retry])
  const shown = oldVersion ? history.status === 'ok' && history.data.find(w => w.version === requestedVersion) : source
  const retryHistory = () => setRetry(v => v + 1)
  const back = { label: 'Mes séances', href: href.myWorkouts }
  if (!source || !shown) return <Page title="Séance" back={back}>
    {state.status === 'loading' || oldVersion && history.status === 'loading' ? <WorkoutLoading />
      : state.status === 'error' ? <WorkoutError message={state.message} retry={reload} />
      : oldVersion && history.status === 'error' ? <WorkoutError message={history.message} retry={retryHistory} />
      : <><p role="alert" className="text-subhead text-label-2">{oldVersion ? 'Cette version est introuvable.' : 'Cette séance ne figure plus dans votre bibliothèque.'}</p>
        <a className="inline-flex min-h-11 items-center text-accent" href={oldVersion ? href.workout(id) : back.href}>{oldVersion ? 'Voir la version actuelle' : 'Revenir à mes séances'}</a></>}
  </Page>
  return <Page title={shown.name} back={back} showAvatar={false}
    subtitle={[shown.goal && GOAL_SHORT[shown.goal], shown.level && LEVELS[shown.level], `Version ${shown.version}`].filter(Boolean).join(' · ')}
    trailing={!oldVersion && <><a href={href.editWorkout(id)} className="pressable flex min-h-11 items-center gap-1.5 px-2 text-subhead font-semibold text-accent"><Pencil size={15} />Modifier</a>
      <WorkoutMenu workout={source} selected={selected} actions={actions} /></>}>
    {actions.feedback}
    {oldVersion && <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-orange/15 px-4 py-1 text-subhead">
      <span className="text-orange">Ancienne version · lecture seule</span><a className="inline-flex min-h-11 items-center font-semibold" href={href.workout(id)}>Voir la version actuelle</a>
    </div>}
    <div className="grid gap-6 desk:grid-cols-[minmax(0,1fr)_minmax(240px,320px)] desk:grid-rows-[auto_1fr] desk:items-start desk:gap-x-8">
      <div className="grid gap-2 desk:col-start-2 desk:row-start-1">
        <StartButton profile={profile} workout={shown} />
        {!oldVersion && <Button disabled={actions.busy} onClick={() => actions.choose(selected ? null : id)} variant="gray">
          {selected ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}{selected ? 'Retirer de la sélection libre' : 'Choisir comme séance libre'}
        </Button>}
      </div>
      <section className="min-w-0 desk:col-start-1 desk:row-span-2 desk:row-start-1" aria-labelledby="workout-programme">
        <h2 id="workout-programme" className="mb-3 text-title2">Programme de la séance</h2>
        <WorkoutSummary data={shown} segments={shown} />
      </section>
      <aside className="min-w-0 desk:col-start-2 desk:row-start-2" aria-label="Suivi de la séance">
        <h2 className="mb-3 text-title2">Suivi de la séance</h2>
        <Group>
          <Row href={href.workoutReports(id)} leading={<Tile><ClipboardList size={17} /></Tile>} title="Bilans de cette séance" />
          <Row href={href.coachAdjust(id, shown.version)} leading={<Tile color="var(--color-incline)"><Sparkles size={17} /></Tile>} title="Ajuster avec le coach" />
          <Row onClick={() => setHistoryOpen(true)} leading={<Tile color="var(--color-label-2)"><History size={17} /></Tile>}
            title="Historique des versions" trailing={`v${shown.version}`} />
        </Group>
        <p className="mt-4 px-1 text-footnote text-label-2">Version {shown.version} enregistrée le {shortDate(shown.created_at)} par {shown.author === 'human' ? shown.author_name : 'ChatGPT'}.</p>
        <p className="mt-1 px-1 text-footnote text-label-2">{shown.origin?.kind === 'catalog' ? 'Issue d’un modèle du catalogue.' : shown.origin?.kind === 'chatgpt' ? 'Issue d’une proposition du coach.' : 'Créée manuellement.'}
          {shown.origin?.conversation_id && <> <a href={href.coachConversation(shown.origin.conversation_id)} className="inline-flex min-h-11 items-center text-accent">Voir la conversation</a></>}</p>
      </aside>
    </div>
    <Sheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="Historique des versions">
      {history.status === 'loading' ? <WorkoutLoading /> : history.status === 'error' ? <WorkoutError message={history.message} retry={retryHistory} />
        : <Group>{history.data.map(w => <Row key={w.version} title={`Version ${w.version}${w.version === source.version ? ' · actuelle' : ''}`}
          subtitle={`${shortDate(w.created_at)} · ${w.author === 'human' ? w.author_name : 'ChatGPT'}`} chevron={false}
          trailing={w.version === shown.version ? <Check size={18} aria-label="Version affichée" /> : <ChevronRight size={17} />}
          onClick={() => { setHistoryOpen(false); navigate(w.version === source.version ? href.workout(id) : `${href.workout(id)}?version=${w.version}`) }} />)}</Group>}
    </Sheet>
  </Page>
}
