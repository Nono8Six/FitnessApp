import { Component, lazy, StrictMode, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Page, Shell } from './components/Shell'
import { Button, Skeleton } from './components/ui'
import { Today } from './features/Today'
import { CourseTest } from './features/CourseTest'
import { Reports } from './features/Reports'
import { Direct, ExecutionSheets } from './features/Direct'
import { ExecutionProvider } from './lib/execution'
import { useCurrentProfile, useProfiles } from './lib/profiles'
import { href, navigate, useRoute, type Route } from './lib/router'
import type { WorkoutInput } from './lib/workouts'
import './styles/index.css'

const Settings = lazy(() => import('./features/Settings').then(module => ({ default: module.Settings })))
const Library = lazy(() => import('./features/Library').then(module => ({ default: module.Library })))
const Editor = lazy(() => import('./features/Editor').then(module => ({ default: module.Editor })))
const Report = lazy(() => import('./features/Report').then(module => ({ default: module.Report })))
const Workout = lazy(() => import('./features/Workout').then(module => ({ default: module.Workout })))
const FouleeTransfer = lazy(() => import('./features/FouleeImport').then(module => ({ default: module.FouleeTransfer })))
const Coach = lazy(() => import('./features/Coach').then(module => ({ default: module.Coach })))
const Planning = lazy(() => import('./features/Planning').then(module => ({ default: module.Planning })))

const screenTitles: Record<Route['name'], string> = {
  today: 'Aujourd’hui', settings: 'Réglages', direct: 'Direct', test: 'Test du mode course',
  coach: 'Coach', library: 'Séances', editor: 'Éditeur', workout: 'Séance', report: 'Bilan',
  recordings: 'Bilans', planning: 'Planning', fouleeTransfer: 'Importer depuis Foulée',
}

class ScreenBoundary extends Component<{ title: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { console.error('Fitness : affichage de l’écran impossible', error) }
  render() {
    if (!this.state.failed) return this.props.children
    return <Page title={this.props.title}>
      <p role="alert" className="mb-3 text-body">Impossible d’afficher cet écran.</p>
      <Button size="md" onClick={() => window.location.reload()}>Recharger l’application</Button>
    </Page>
  }
}

function ProfileLoading() {
  const profiles = useProfiles()
  return <Page title="Fitness">{profiles.status === 'loading' && <Skeleton label="Chargement du profil" />}</Page>
}

function App() {
  const route = useRoute()
  const profile = useCurrentProfile()
  const [fouleeImport, setFouleeImport] = useState<{ profile: string; workout: WorkoutInput }>()
  const editingImport = route.name === 'editor' && route.fromFoulee === true
  const previousProfile = useRef(profile?.id)
  useEffect(() => {
    if (previousProfile.current && previousProfile.current !== profile?.id) {
      if (route.name === 'coach') navigate(href.coach)
      if (route.name === 'editor' || route.name === 'workout') navigate(href.library)
      if (route.name === 'report' || (route.name === 'recordings' && route.workoutId)) navigate(href.recordings)
      if (route.name === 'planning' && (route.report || route.activity)) navigate(href.planning)
    }
    previousProfile.current = profile?.id
  }, [profile?.id, route.name])
  const openImportedWorkout = (workout: WorkoutInput) => {
    if (!profile) return
    setFouleeImport({ profile: profile.id, workout })
    navigate(href.fouleeWorkout)
  }
  return (
    <Shell route={route}>
      <ScreenBoundary key={`${profile?.id}:${JSON.stringify(route)}`} title={screenTitles[route.name]}>
        <Suspense fallback={<Page title={screenTitles[route.name]}><Skeleton label="Chargement de l’écran" /></Page>}>
          {route.name === 'test' ? <CourseTest /> : route.name === 'direct' ? <Direct /> : route.name === 'settings' ? <Settings treadmillOpen={route.treadmill} /> : !profile ? <ProfileLoading />
            : route.name === 'library' ? <Library profile={profile.id} initialView={route.view} onImport={openImportedWorkout} />
            : route.name === 'fouleeTransfer' ? <FouleeTransfer profile={profile} query={route.query} onImport={openImportedWorkout} />
            : route.name === 'editor' ? editingImport && fouleeImport?.profile !== profile.id
              ? <Page title="Importer depuis Foulée" back={{ label: 'Séances', href: href.myWorkouts }}>
                <p className="text-subhead text-label-2">Sélectionnez de nouveau le fichier dans Séances pour reprendre l’import.</p>
              </Page>
              : <Editor profile={profile.id} id={route.id} proposalId={route.proposalId} imported={editingImport ? fouleeImport?.workout : undefined} />
            : route.name === 'workout' ? <Workout profile={profile.id} id={route.id} requestedVersion={route.version} />
            : route.name === 'report' ? <Report profile={profile.id} id={route.id} />
            : route.name === 'recordings' ? <Reports profile={profile.id} workoutId={route.workoutId} />
            : route.name === 'planning' ? <Planning profile={profile.id} week={route.week} day={route.day} activity={route.activity} report={route.report} prepare={route.prepare} view={route.view} month={route.month} />
            : route.name === 'coach' ? <Coach profile={profile.id} reportId={route.reportId} target={route.target} conversationId={route.conversationId} createWorkout={route.createWorkout} goalAction={route.goalAction} />
            : <Today profile={profile.id} />}
        </Suspense>
      </ScreenBoundary>
    </Shell>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ExecutionProvider><App /><ExecutionSheets /></ExecutionProvider>
  </StrictMode>,
)
