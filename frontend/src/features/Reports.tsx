import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Clock3, History } from 'lucide-react'
import { Page } from '../components/Shell'
import { Button, Group, Row, Skeleton, Tile } from '../components/ui'
import { WorkoutError } from '../components/WorkoutSummary'
import { errorMessage } from '../lib/api'
import { clock } from '../lib/format'
import { href } from '../lib/router'
import { readRecordings, recordingDate, recordingLabel, type RecordedBrief, type RecordingList } from '../lib/recordings'

const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
const dayTime = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function RecordingRow({ row, latest = false }: { row: RecordedBrief; latest?: boolean }) {
  return <a href={href.report(row.id)} className="pressable report-list-row">
    <div>
      <time dateTime={row.started_at} className="num text-footnote text-label-2 first-letter:uppercase block">
        {latest ? recordingDate(row.started_at) : dayTime.format(new Date(row.started_at))}
      </time>
      <p className="mt-1 break-words text-headline">{row.name}</p>
      <div className="report-line-meta num text-footnote text-label-2">
        <span className="inline-flex items-center gap-1 font-semibold text-time"><Clock3 size={14} aria-hidden />
          <span className="sr-only">Durée active </span>{clock(row.active_s)}</span>
        <span className="inline-flex items-center gap-1">{row.phase === 'completed' && <Check size={14} className="text-green" aria-hidden />}
          {recordingLabel(row.phase)}</span>
        {row.mode === 'simulation' && <span>Simulation</span>}
        {row.feeling !== null && <span>Ressenti {row.feeling}/10</span>}
      </div>
    </div>
    <ChevronRight size={18} aria-hidden className="text-label-2" />
  </a>
}

export function RecordingRows({ profile, workoutId, latest = false }: { profile: string; workoutId?: string; latest?: boolean }) {
  const [data, setData] = useState<RecordingList>(), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const request = useRef(0)
  const load = async (after?: string) => {
    const current = ++request.current
    setBusy(true); setError('')
    try {
      const next = await readRecordings(profile, after, workoutId)
      if (current === request.current) setData(old => ({ ...next, items: after ? [...(old?.items ?? []), ...next.items] : next.items }))
    } catch (e) { if (current === request.current) setError(errorMessage(e)) }
    finally { if (current === request.current) setBusy(false) }
  }
  useEffect(() => {
    setData(undefined)
    void load()
    return () => { request.current++ }
  }, [profile, workoutId])
  const groups = new Map<string, RecordedBrief[]>()
  if (!latest) for (const row of data?.items ?? []) {
    const key = month.format(new Date(row.started_at))
    const list = groups.get(key)
    if (list) list.push(row)
    else groups.set(key, [row])
  }
  return <div className="min-w-0">
    {!data && !error && <Skeleton label="Chargement des bilans" />}
    {error && <WorkoutError message={error} retry={() => void load(data?.next ?? undefined)} />}
    {data?.items.length === 0 && <Group>
      <Row leading={<Tile color="var(--color-distance)"><History size={19} /></Tile>} title={workoutId ? 'Aucun bilan pour cette séance' : 'Aucun bilan'} />
      {!latest && <Row title="Choisir une séance" href={href.library} />}
    </Group>}
    {latest && data?.items[0] && <Group><RecordingRow row={data.items[0]} latest /></Group>}
    {!latest && <div className="grid gap-6">{Array.from(groups, ([label, rows]) =>
      <Group key={label} header={<span className="block first-letter:uppercase">{label}</span>}>
        {rows.map(row => <RecordingRow key={row.id} row={row} />)}
      </Group>)}</div>}
    {!latest && data?.next && <Button className="mt-4 w-full" variant="gray" disabled={busy} onClick={() => void load(data.next ?? undefined)}>{busy ? 'Chargement…' : 'Bilans précédents'}</Button>}
  </div>
}

export function Reports({ profile, workoutId }: { profile: string; workoutId?: string }) {
  return <Page title="Bilans" back={workoutId ? { label: 'Séance', href: href.workout(workoutId) } : undefined}>
    <div className="desk:max-w-[760px]"><RecordingRows profile={profile} workoutId={workoutId} /></div>
  </Page>
}
