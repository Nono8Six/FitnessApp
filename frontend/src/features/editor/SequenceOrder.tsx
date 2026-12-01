import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { KIND_LABEL } from '../../lib/workouts'
import { clock } from '../../lib/format'
import { isCycle, seconds, type Entry } from './sequence'

const title = (e: Entry) => isCycle(e) ? `Cycle × ${Number.isFinite(e.repeat) ? e.repeat : '—'}` : KIND_LABEL[e.step.kind]

function OrderRow({ entry, index, length, move }: { entry: Entry; index: number; length: number; move: (from: number, to: number) => void }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: entry.key })
  const label = title(entry)
  return <li ref={setNodeRef} className="sequence-order-row" data-dragging={isDragging || undefined}
    style={{ transform: CSS.Transform.toString(transform), transition }}>
    <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Déplacer ${label}, position ${index + 1}`}
      className="sequence-grip"><GripVertical size={20} /></button>
    <div className="min-w-0 flex-1">
      <strong className="block text-subhead">{label}</strong>
      <span className="text-footnote text-label-2">{index + 1} sur {length} · {Number.isFinite(seconds(entry)) ? clock(seconds(entry)) : '—'}</span>
    </div>
    <button type="button" className="sequence-icon-button" disabled={!index} aria-label={`Monter ${label}, position ${index + 1}`} onClick={() => move(index, index - 1)}><ArrowUp size={17} /></button>
    <button type="button" className="sequence-icon-button" disabled={index === length - 1} aria-label={`Descendre ${label}, position ${index + 1}`} onClick={() => move(index, index + 1)}><ArrowDown size={17} /></button>
  </li>
}

export function SequenceOrder({ entries, onMove }: { entries: Entry[]; onMove: (from: number, to: number) => void }) {
  const ids = entries.map(e => e.key)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const name = (id: string | number) => { const e = entries.find(e => e.key === id); return e ? title(e) : 'Bloc' }
  return <DndContext sensors={sensors} collisionDetection={closestCenter}
    accessibility={{
      screenReaderInstructions: { draggable: 'Espace pour saisir. Flèches pour déplacer. Espace pour déposer, Échap pour annuler.' },
      announcements: {
        onDragStart: ({ active }) => name(active.id) + ' saisi.',
        onDragOver: ({ over }) => over ? `Position ${ids.indexOf(Number(over.id)) + 1} sur ${ids.length}.` : undefined,
        onDragEnd: ({ active, over }) => over ? name(active.id) + ' déposé.' : 'Déplacement annulé.',
        onDragCancel: () => 'Déplacement annulé.',
      },
    }}
    onDragEnd={({ active, over }) => {
      if (!over || active.id === over.id) return
      const from = ids.indexOf(Number(active.id)), to = ids.indexOf(Number(over.id))
      if (from >= 0 && to >= 0) onMove(from, to)
    }}>
    <p className="mb-3 text-subhead text-label-2">Faites glisser une poignée ou utilisez les flèches.</p>
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      <ol className="sequence-order-list">{entries.map((e, i) => <OrderRow key={e.key} entry={e} index={i} length={entries.length} move={onMove} />)}</ol>
    </SortableContext>
  </DndContext>
}
