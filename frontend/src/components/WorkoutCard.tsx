import { ChevronRight, Flame, Mountain } from 'lucide-react'
import { ProgrammeMini } from './charts'
import { RunIcon } from './Icons'
import { Glyph } from './ui'
import { calories, clock, dec1, formatDistance } from '../lib/format'
import { GOALS, LEVELS, type Preview, type WorkoutInput } from '../lib/workouts'

type CardData = WorkoutInput & Preview

function WorkoutLabels({ data, showGoal }: { data: CardData; showGoal: boolean }) {
  const level = data.level ? LEVELS[data.level] : `${dec1(data.summary.minSpeed)}–${dec1(data.summary.maxSpeed)} km/h`
  return <p className="num mt-0.5 text-footnote text-label-2">
    {showGoal && data.goal && <>{GOALS[data.goal]} · </>}{level} · {data.summary.count} segment{data.summary.count > 1 ? 's' : ''}
  </p>
}

export function WorkoutCard({ data: p, description, showChevron = true, showGoal = false, heading: Heading = 'h3' }: {
  data: CardData
  description?: string
  showChevron?: boolean
  showGoal?: boolean
  heading?: 'h2' | 'h3'
}) {
  const Icon = p.goal === 'incline' ? Mountain : p.goal === 'calories' ? Flame : RunIcon
  return <>
    <div className="flex items-center gap-3">
      <Glyph size={40}><Icon size={21} /></Glyph>
      <div className="min-w-0 flex-1">
        <Heading className="break-words text-headline">{p.name}</Heading>
        {description ? <p className="mt-1 text-subhead text-label-2">{description}</p> : <WorkoutLabels data={p} showGoal={showGoal} />}
      </div>
      {showChevron && <ChevronRight size={18} aria-hidden className="shrink-0 text-label-2" />}
    </div>
    <ProgrammeMini blocks={p.blocks} height={46} className={description ? 'mt-auto' : 'mt-3'} />
    <WorkoutMetrics summary={p.summary} />
  </>
}

export function WorkoutMetrics({ summary }: { summary: Preview['summary'] }) {
  const energy = calories(summary.energy)
  const distance = formatDistance(summary.km)
  return <dl className="workout-card-stats num">
    <div><dt>Durée</dt><dd className="text-time">{clock(summary.sec)}</dd></div>
    <div><dt>Distance</dt><dd className="text-distance">{distance.value} <small>{distance.unit}</small></dd></div>
    <div><dt>Kcal actives</dt><dd className={energy === null ? 'text-label-3' : 'text-energy'}>{energy ?? '--'}</dd></div>
  </dl>
}
