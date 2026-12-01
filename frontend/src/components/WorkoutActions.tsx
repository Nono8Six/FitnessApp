import { Bookmark, BookmarkMinus, Copy, Ellipsis, History, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '../lib/api'
import { href, navigate } from '../lib/router'
import { deleteWorkout, duplicateWorkout, selectWorkout, type Workout } from '../lib/workouts'
import { Menu } from './Menu'
import { Button, Sheet } from './ui'

export function useWorkoutActions(profile: string, onSelection: () => void, onDeleted: () => void) {
  const [pendingDelete, setPendingDelete] = useState<{ workout: Workout; selected: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const pending = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])

  const run = async <T,>(request: () => Promise<T>, onSuccess: (result: T) => void) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await request()
      if (active.current) onSuccess(result)
    } catch (e) {
      console.warn('Fitness : gestion de séance impossible', e)
      if (active.current) setError(errorMessage(e))
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }
  const closeDelete = () => {
    if (!pending.current) { setPendingDelete(null); setError('') }
  }
  const feedback = <>
    {!pendingDelete && error && <p role="alert" className="my-3 rounded-xl bg-red/15 px-4 py-3 text-subhead text-red">{error}</p>}
    <Sheet open={!!pendingDelete} onClose={closeDelete} title="Supprimer la séance">
      {pendingDelete && <>
        <p className="mb-5 text-subhead text-label-2">« {pendingDelete.workout.name} » et toutes ses versions seront supprimées.{pendingDelete.selected && ' Elle sera aussi retirée de la sélection libre.'}</p>
        {error && <p role="alert" className="mb-3 text-subhead text-red">{error}</p>}
        <Button variant="danger" className="w-full" disabled={busy}
          onClick={() => void run(() => deleteWorkout(profile, pendingDelete.workout.id), () => { setPendingDelete(null); onDeleted() })}>
          {busy ? 'Suppression…' : 'Supprimer la séance'}
        </Button>
        <Button variant="gray" className="mt-2 w-full" disabled={busy} onClick={closeDelete}>Annuler</Button>
      </>}
    </Sheet>
  </>
  return {
    busy, feedback,
    choose: (id: string | null) => void run(() => selectWorkout(profile, id), onSelection),
    duplicate: (id: string) => void run(() => duplicateWorkout(profile, id), copy => navigate(href.workout(copy.id))),
    askDelete: (workout: Workout, selected: boolean) => { setError(''); setPendingDelete({ workout, selected }) },
  }
}

export function WorkoutMenu({ workout, selected, actions, inLibrary = false }: {
  workout: Workout; selected: boolean; actions: ReturnType<typeof useWorkoutActions>; inLibrary?: boolean
}) {
  const { id } = workout
  return <Menu label={`Gérer la séance « ${workout.name} »`} disabled={actions.busy}
    className="workout-more pressable" button={<Ellipsis size={21} aria-hidden />}
    items={[
      ...(inLibrary ? [
        { label: 'Modifier', icon: <Pencil size={17} />, onSelect: () => navigate(href.editWorkout(id)) },
        { label: selected ? 'Retirer de la sélection libre' : 'Choisir comme séance libre', icon: selected ? <BookmarkMinus size={17} /> : <Bookmark size={17} />,
          onSelect: () => actions.choose(selected ? null : id) },
        { label: 'Ajuster avec le coach', icon: <Sparkles size={17} />, onSelect: () => navigate(href.coachAdjust(id, workout.version)) },
        { label: 'Voir les bilans', icon: <History size={17} />, onSelect: () => navigate(href.workoutReports(id)) },
      ] : []),
      { label: 'Dupliquer', icon: <Copy size={17} />, onSelect: () => actions.duplicate(id) },
      'separator',
      { label: 'Supprimer…', destructive: true, icon: <Trash2 size={17} />, onSelect: () => actions.askDelete(workout, selected) },
    ]} />
}
