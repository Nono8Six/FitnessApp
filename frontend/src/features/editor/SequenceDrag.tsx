import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection } from '@dnd-kit/core'
import { GripVertical } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button, Sheet } from '../../components/ui'
import { KIND_LABEL } from '../../lib/workouts'
import { isCycle, moveEntry, type Entry, type Place } from './sequence'

const name = (entry: Entry) => isCycle(entry) ? 'Répétition' : KIND_LABEL[entry.step.kind]
const locationName = (entries: Entry[], parent: number | null) => parent === null ? 'Séance' : `Répétition du bloc ${entries.findIndex(e => e.key === parent) + 1}`
const positionName = (list: Entry[], index: number) => index < list.length ? `Avant ${name(list[index]).toLowerCase()}` : `Après ${name(list[list.length - 1]).toLowerCase()}`

// Les lignes internes recouvrent le cycle. Un bloc peut les viser, tandis
// qu’une répétition entière utilise toujours les bords extérieurs du cycle.
const timelineCollision: CollisionDetection = args => {
  const hits = pointerWithin(args)
  const inner = hits.find(hit => hit.data?.droppableContainer.data.current?.place.parent !== null)
  const outer = hits.find(hit => hit.data?.droppableContainer.data.current?.place.parent === null)
  const hit = (args.active.data.current?.cycle ? undefined : inner) ?? outer
  return hit ? [hit] : []
}

export function DropBand({ id, place, half, level }: { id: string; place: Place; half: 'top' | 'bottom'; level: 'root' | 'step' }) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { place } })
  return <span aria-hidden ref={setNodeRef} className={`sequence-drop-band drop-${half} drop-${level}`} data-over={isOver || undefined} />
}

export function MoveHandle({ entry, position, number, disabled, onChoose }: {
  entry: Entry; position: string; number?: number; disabled?: boolean; onChoose: () => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: entry.key, disabled, attributes: { roleDescription: 'poignée de déplacement' }, data: { cycle: isCycle(entry), entry } })
  return <button type="button" ref={setNodeRef} {...attributes} {...listeners} disabled={disabled}
    aria-label={`Déplacer ${position} · ${name(entry)}`} onClick={onChoose} className="sequence-grip timeline-grip" data-dragging={isDragging || undefined}>
    {number !== undefined && <span aria-hidden>{String(number).padStart(2, '0')}</span>}<GripVertical size={18} aria-hidden />
  </button>
}

function EndOfSession({ index }: { index: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'outside-at-end', data: { place: { parent: null, index } } })
  return <div ref={setNodeRef} className="sequence-exit" data-over={isOver || undefined}>Sortir du cycle en fin de séance</div>
}

export function SequenceDrag({ entries, onMove, children }: { entries: Entry[]; onMove: (key: number, to: Place) => void; children: ReactNode }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const [active, setActive] = useState<Entry>()
  const [over, setOver] = useState<Place>()
  const cycle = entries.find(e => e.key === over?.parent)
  const siblings = cycle && isCycle(cycle) ? cycle.steps : entries
  const outcome = active && over ? moveEntry(entries, active.key, over) : undefined
  const hint = over ? outcome?.error ?? (outcome?.entries === entries ? 'Position actuelle' : `${locationName(entries, over.parent)} · ${positionName(siblings, over.index)}`) : 'Hors du déroulé · relâcher pour annuler'
  const reset = () => { setActive(undefined); setOver(undefined) }
  return <DndContext sensors={sensors} collisionDetection={timelineCollision}
    accessibility={{ screenReaderInstructions: { draggable: 'Activez la poignée pour choisir une position.' },
      announcements: { onDragStart: () => 'Déplacement en cours.', onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => 'Déplacement annulé.' } }}
    onDragStart={event => setActive(event.active.data.current?.entry)}
    onDragOver={event => setOver(event.over?.data.current?.place)}
    onDragCancel={reset}
    onDragEnd={event => {
      const place = event.over?.data.current?.place
      if (place) onMove(Number(event.active.id), place)
      reset()
    }}>
    <div className="timeline" data-moving={active ? true : undefined} data-blocked={outcome?.error ? true : undefined}>
      {children}
      {active && !isCycle(active) && entries.some(e => isCycle(e) && e.steps.includes(active)) && <EndOfSession index={entries.length} />}
    </div>
    <DragOverlay dropAnimation={null} style={{ pointerEvents: 'none' }}>
      {active && <div className="moving-grip"><GripVertical size={20} /></div>}
    </DragOverlay>
    {active && <div className="sequence-drop-hint" data-blocked={outcome?.error ? true : undefined}>
      <GripVertical size={18} aria-hidden /><div><strong>{name(active)}</strong><span>{hint}</span></div>
    </div>}
  </DndContext>
}

// Le toucher simple et le clavier donnent accès aux mêmes destinations que le geste.
export function MoveSheet({ entries, entry, onMove, onClose }: {
  entries: Entry[]; entry: Entry; onMove: (key: number, to: Place) => void; onClose: () => void
}) {
  const [selected, setSelected] = useState('')
  const groups = [{ parent: null as number | null, list: entries },
    ...(!isCycle(entry) ? entries.filter(isCycle).map(c => ({ parent: c.key, list: c.steps as Entry[] })) : [])]
  const options = groups.map(({ parent, list }) => ({ parent, places: Array.from({ length: list.length + 1 }, (_, index) => {
    const place = { parent, index }
    return { place, value: `${parent ?? 'root'}:${index}`, label: positionName(list, index) }
  }).filter(o => moveEntry(entries, entry.key, o.place).entries !== entries) }))
  const choice = options.flatMap(g => g.places).find(o => o.value === selected)
  return <Sheet open title={`Déplacer · ${name(entry)}`} onClose={onClose} footer={<Button className="w-full" disabled={!choice} onClick={() => {
    if (choice) { onMove(entry.key, choice.place); onClose() }
  }}>Déplacer ici</Button>}>
    <label className="block text-subhead">Nouvelle position
      <select className="sequence-position-select" value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">Choisir une position</option>
        {options.filter(g => g.places.length).map(g => <optgroup key={g.parent ?? 'root'} label={locationName(entries, g.parent)}>
          {g.places.map(o => <option key={o.value} value={o.value}>{o.place.index + 1} · {o.label}</option>)}
        </optgroup>)}
      </select>
    </label>
  </Sheet>
}
