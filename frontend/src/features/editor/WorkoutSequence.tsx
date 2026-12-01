import { Activity, ChevronRight, Copy, Ellipsis, Flag, Footprints, ListPlus, Plus, Repeat2, Sunrise, Trash2, Undo2, Ungroup, Waves } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import { Menu } from '../../components/Menu'
import { Button, cx, Sheet } from '../../components/ui'
import { ProgrammeMini } from '../../components/charts'
import { clock, dec1 } from '../../lib/format'
import type { ValidationIssue } from '../../lib/api'
import { isHard, KIND_LABEL, type Preview, type Step } from '../../lib/workouts'
import { BlockFields, EditorNumberInput, NumberNudges } from './BlockFields'
import { DropBand, MoveHandle, MoveSheet, SequenceDrag } from './SequenceDrag'
import { cycleEntry, initialStep, isCycle, moveEntry, readEntry, repeatError, reservedSegments, seconds, segments, stepEntry, toFields, toItem, tours, withRepeat, type CycleEntry, type Entry, type Place, type StepEntry } from './sequence'

type Phase = Step['kind'] | 'repeat'
const icons = { warmup: Sunrise, run: Activity, steady: Waves, recover: Footprints, cooldown: Flag, repeat: Repeat2 }
const phases: Phase[] = ['warmup', 'repeat', 'run', 'recover', 'steady', 'cooldown']
const titles = { ...KIND_LABEL, repeat: 'Répétition' }
const label = (entry: Entry) => isCycle(entry) ? 'Répétition' : KIND_LABEL[entry.step.kind]
const time = (sec: number) => Number.isFinite(sec) && sec >= 0 ? clock(sec) : '—'
const target = (n: number) => Number.isInteger(n) ? String(n) : Number.isFinite(n) ? dec1(n) : '—'
const isStep = (e: Entry): e is StepEntry => !isCycle(e)
const count = (n: number) => Number.isInteger(n) && n > 0 ? n : '—'
const tourLabel = (n: number) => `${count(n)} tour${n === 1 ? '' : 's'}`
const mobileEditor = window.matchMedia('(width < 900px)')
function subscribeLayout(notify: () => void) {
  mobileEditor.addEventListener('change', notify)
  return () => mobileEditor.removeEventListener('change', notify)
}

type Panel = { type: 'add'; parent: number | null; index: number } | { type: 'edit' | 'group'; parent: number | null; key: number }

function PhaseIcon({ phase }: { phase: Phase }) {
  const Icon = icons[phase]
  return <span className={cx('phase-icon', phase === 'repeat' && 'phase-cycle', phase !== 'repeat' && isHard(phase) && 'phase-work')}><Icon size={19} aria-hidden /></span>
}

function Palette({ cycle, available, onPick }: { cycle: boolean; available: number; onPick: (phase: Phase) => void }) {
  return <div className="block-palette">{phases.filter(phase => !cycle || phase !== 'repeat').map(phase => {
    const repeat = phase === 'repeat'
    return <button type="button" key={phase} disabled={available < (repeat ? 6 : 1)} onClick={() => onPick(phase)}>
      <PhaseIcon phase={phase} /><span><strong>{titles[phase]}</strong><small>{repeat ? '3 × effort et récupération' : time(initialStep(phase).sec)}</small></span><Plus size={16} aria-hidden />
    </button>
  })}</div>
}

function insertionContext(list: Entry[], index: number) {
  if (index === 0) return 'En première position'
  const previous = label(list[index - 1])
  if (index < list.length) return `Entre « ${previous} » et « ${label(list[index])} » · position ${index + 1}`
  return `Après « ${previous} » · position ${index + 1}`
}

function EditBlockButton({ entry, position, issue, onEdit }: {
  entry: StepEntry; position: string; issue: boolean; onEdit: () => void
}) {
  return <button id={'edit-block-' + entry.key} type="button" className="sequence-open" onClick={onEdit} aria-label={`Modifier ${position} · ${label(entry)}`} aria-describedby={`summary-block-${entry.key} duration-block-${entry.key}`}>
    <strong className="sequence-name">{label(entry)}</strong>
    <span id={'duration-block-' + entry.key} className="sequence-duration">{time(seconds(entry))}</span>
    <span className="sequence-details" id={'summary-block-' + entry.key}>
      <span>{target(entry.step.speed)} km/h</span><span>pente {target(entry.step.incline)} %</span>
      {issue && <span className="text-red">À corriger</span>}
    </span>
  </button>
}

function CycleHeader({ cycle, index, compact, open, issue, maxRepeat, onActivate, onRepeat }: {
  cycle: CycleEntry; index: number; compact: boolean; open: boolean; issue: boolean; maxRepeat: number
  onActivate: () => void; onRepeat: (count: number, raw?: string) => void
}) {
  const actionId = 'edit-block-' + cycle.key
  const durationId = 'duration-block-' + cycle.key
  const countError = repeatError(cycle.repeat, maxRepeat)
  const issueText = countError ?? (issue ? 'À corriger' : undefined)
  const issueId = 'cycle-issue-' + cycle.key
  const countText = tourLabel(countError ? NaN : cycle.repeat)
  return <>
    <button id={actionId} type="button" className="cycle-heading-action" onClick={onActivate}
      aria-label={compact ? `Répétition du bloc ${index + 1} · ${countText}` : `Modifier le bloc ${index + 1} · Répétition`}
      aria-describedby={issueText ? `${durationId} ${issueId}` : durationId}
      aria-expanded={compact ? open : undefined} aria-controls={compact ? 'cycle-steps-' + cycle.key : undefined}>
      {compact && <ChevronRight size={17} aria-hidden />}
      <span><strong className="sequence-name">{open ? 'Répétition' : countText}</strong>
        {!compact && <small>{cycle.steps.length} étape{cycle.steps.length === 1 ? '' : 's'} par tour</small>}</span>
    </button>
    {open && <NumberNudges label={`les tours du bloc ${index + 1}`} value={cycle.repeat} min={1} max={maxRepeat} increment={1} onChange={onRepeat}>
      <span className="cycle-count-entry">
        <EditorNumberInput integer value={cycle.repeat} raw={cycle.fields.Répéter} onValueChange={onRepeat}
          aria-label={`Nombre de tours du bloc ${index + 1}`} aria-invalid={!!countError} aria-describedby={countError ? issueId : undefined}
          enterKeyHint="done" onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (countError) e.currentTarget.select()
            else e.currentTarget.blur()
          }} />
        <output aria-live="polite" aria-atomic="true">{countText}</output>
      </span>
    </NumberNudges>}
    <label htmlFor={actionId} id={durationId} className="sequence-duration cycle-duration"><span className="sr-only">Durée totale </span>{countError ? '—' : time(seconds(cycle))}</label>
    {issueText && <span id={issueId} className="cycle-issue text-red">{issueText}</span>}
  </>
}

export function WorkoutSequence({ entries, onChange, preview, issues = [], pending }: {
  entries: Entry[]; onChange: (entries: Entry[]) => void; preview?: Preview; issues?: ValidationIssue[]; pending: boolean
}) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const [groupEnd, setGroupEnd] = useState(0)
  const [removed, setRemoved] = useState<{ parent: number | null; index: number; entry: Entry } | null>(null)
  const [moved, setMoved] = useState<{ previous: Entry[]; message: string } | null>(null)
  const [moveError, setMoveError] = useState('')
  const [choosing, setChoosing] = useState<Entry>()
  const [announcement, setAnnouncement] = useState('')
  const compact = useSyncExternalStore(subscribeLayout, () => mobileEditor.matches)
  const [openCycles, setOpenCycles] = useState<Record<number, boolean>>({})
  const setCycleOpen = (key: number, open: boolean) => setOpenCycles(current => ({ ...current, [key]: open }))
  const focusKey = useRef<number | null>(null)
  const owner = (key?: number | null) => entries.find((e): e is CycleEntry => e.key === key && isCycle(e))
  const parent = owner(panel?.parent)
  const list = parent?.steps ?? entries
  const editing = panel && 'key' in panel ? list.find(e => e.key === panel.key) : undefined
  const selectedIndex = editing ? list.indexOf(editing) : -1
  const expanded = entries.reduce((sum, e) => sum + segments(e), 0)
  const reserved = entries.reduce((sum, e) => sum + reservedSegments(e), 0)
  const remaining = Math.max(0, 120 - reserved)
  const maxRepeat = (cycle: CycleEntry) => {
    const otherSegments = entries.reduce((sum, e) => e.key === cycle.key ? sum : sum + reservedSegments(e), 0)
    return Math.max(1, Math.floor((120 - otherSegments) / cycle.steps.length))
  }
  const setList = (next: Entry[], container?: CycleEntry) => {
    if (!container) onChange(next)
    else if (next.every(isStep)) onChange(entries.map(e => e.key === container.key ? { ...container, steps: next } : e))
    else throw new Error('Une répétition peut uniquement contenir des étapes simples.')
    setRemoved(null)
    setMoved(null)
    setMoveError('')
  }
  const move = (key: number, to: Place) => {
    const result = moveEntry(entries, key, to)
    if (result.error) { setMoveError(result.error); return }
    if (result.entries === entries) return
    const emptied = entries.some(e => isCycle(e) && !result.entries.some(next => next.key === e.key))
    const message = emptied ? 'Bloc déplacé · répétition vide retirée' : 'Bloc déplacé'
    setList(result.entries)
    if (to.parent !== null) setCycleOpen(to.parent, true)
    setMoved({ previous: entries, message })
    setAnnouncement(message)
  }
  const close = () => {
    setPanel(null)
    const key = focusKey.current
    focusKey.current = null
    if (key !== null) requestAnimationFrame(() => document.getElementById('edit-block-' + key)?.focus())
  }
  const insert = (phase: Phase, index: number, container?: CycleEntry) => {
    const item = phase === 'repeat' ? cycleEntry([stepEntry(initialStep('run')), stepEntry(initialStep('recover'))]) : stepEntry(initialStep(phase))
    const siblings = container?.steps ?? entries
    setList(siblings.toSpliced(index, 0, item), container)
    if (isCycle(item)) setCycleOpen(item.key, true)
    focusKey.current = item.key
    setPanel({ type: 'edit', key: item.key, parent: container?.key ?? null })
  }
  const path = (index: number, container?: CycleEntry) => container ? ['items', entries.indexOf(container), 'steps', index] : ['items', index]
  const hasIssue = (at: (string | number)[]) => issues.some(issue => at.every((key, index) => issue.path[index] === key))
  const openAdd = (index: number, container?: CycleEntry) => setPanel({ type: 'add', parent: container?.key ?? null, index })
  const renderLine = (e: Entry, i: number, container?: CycleEntry) => {
    const siblings = container?.steps ?? entries
    const parentKey = container?.key ?? null
    const position = container ? `l’étape ${i + 1} du cycle` : `le bloc ${i + 1}`
    const edit = () => { focusKey.current = e.key; setPanel({ type: 'edit', key: e.key, parent: parentKey }) }
    const issue = hasIssue(path(i, container))
    const mobileCycle = compact && isCycle(e)
    const open = !compact || !!openCycles[e.key]
    return <div className={cx('sequence-line', isCycle(e) && 'cycle-heading')} data-open={isCycle(e) && open || undefined}>
      <MoveHandle entry={e} position={position} disabled={!container && entries.length === 1} onChoose={() => setChoosing(e)} />
      {isCycle(e) ? <CycleHeader cycle={e} index={i} compact={compact} open={open} issue={issue} maxRepeat={maxRepeat(e)}
        onActivate={compact ? () => setCycleOpen(e.key, !open) : edit}
        onRepeat={(repeat, raw) => setList(entries.toSpliced(i, 1, withRepeat(e, repeat, raw)))} />
        : <EditBlockButton entry={e} position={position} issue={issue} onEdit={edit} />}
      <Menu label={`Actions pour ${position}`} className="sequence-icon-button" button={<Ellipsis size={17} />} items={[
        ...(mobileCycle ? [{ label: 'Modifier le nombre de tours', icon: <Repeat2 size={17} />, onSelect: edit }] : []),
        { label: 'Insérer avant', icon: <ListPlus size={17} />, disabled: remaining < tours(container), onSelect: () => openAdd(i, container) },
        { label: 'Insérer après', icon: <ListPlus size={17} />, disabled: remaining < tours(container), onSelect: () => openAdd(i + 1, container) },
        { label: 'Dupliquer', icon: <Copy size={17} />, disabled: remaining < reservedSegments(e) * tours(container), onSelect: () => {
          const copy = readEntry(toItem(e), toFields(e))
          setList(siblings.toSpliced(i + 1, 0, copy), container)
          if (isCycle(copy)) setCycleOpen(copy.key, true)
          setAnnouncement(`${label(e)} dupliqué en position ${i + 2}.`)
        } },
        ...(!container && isStep(e) ? [{ label: 'Répéter des blocs…', icon: <Repeat2 size={17} />, disabled: remaining < 1, onSelect: () => {
          setGroupEnd(i); setPanel({ type: 'group', key: e.key, parent: null })
        } }] : []),
        ...(isCycle(e) ? [{ label: 'Dissocier les étapes', icon: <Ungroup size={17} />, onSelect: () => {
          setList(entries.toSpliced(i, 1, ...e.steps))
          setAnnouncement('Répétition retirée. Les étapes sont conservées dans leur ordre.')
        } }] : []),
        'separator',
        { label: 'Retirer', icon: <Trash2 size={17} />, destructive: true, disabled: !!container && siblings.length === 1, onSelect: () => {
          setList(siblings.toSpliced(i, 1), container)
          setRemoved({ parent: parentKey, index: i, entry: e })
          setAnnouncement(`Bloc retiré · ${label(e)}.`)
        } },
      ]} />
      {container && <><DropBand id={e.key + '-before'} half="top" level="step" place={{ parent: parentKey, index: i }} />
        <DropBand id={e.key + '-after'} half="bottom" level="step" place={{ parent: parentKey, index: i + 1 }} /></>}
      {isCycle(e) && <DropBand id={e.key + '-inside-first'} half="bottom" level="step" place={{ parent: e.key, index: 0 }} />}
    </div>
  }
  const groupOptions: StepEntry[] = []
  if (panel?.type === 'group') {
    for (const e of entries.slice(selectedIndex)) {
      if (isCycle(e) || groupOptions.length >= remaining) break
      groupOptions.push(e)
    }
  }
  const addButton = (container?: CycleEntry) => <button type="button" className="sequence-add" disabled={remaining < tours(container)}
    onClick={() => openAdd(container?.steps.length ?? entries.length, container)}>
    <Plus size={17} />{container ? 'Ajouter au cycle' : 'Ajouter un bloc'}
  </button>
  const insertBetween = (index: number, container?: CycleEntry) => {
    if (index === 0 || remaining < tours(container)) return null
    const position = container ? `les étapes ${index} et ${index + 1} de la répétition du bloc ${entries.indexOf(container) + 1}` : `les blocs ${index} et ${index + 1}`
    const description = `Insérer entre ${position}`
    return <button type="button" className="sequence-insert" aria-label={description}
      title={description} onClick={() => openAdd(index, container)}><Plus size={16} aria-hidden /></button>
  }
  return <section aria-labelledby="sequence-title" className="workout-sequence">
    <div className="sequence-title"><h2 id="sequence-title">Déroulé</h2>{!!entries.length && addButton()}</div>
    {!!entries.length && <div className="sequence-overview">
      <div><span className="num text-time">{preview ? time(preview.summary.sec) : '—'}</span><small>{pending ? 'Calcul…' : `${count(expanded)} segment${expanded > 1 ? 's' : ''}`}</small></div>
      {preview && <ProgrammeMini blocks={preview.blocks} height={38} className="min-w-0" />}
    </div>}
    {!entries.length ? <><p className="mb-3 text-subhead text-label-2">Choisissez le premier bloc.</p><Palette cycle={false} available={120} onPick={phase => insert(phase, 0)} /></>
      : <>
        <SequenceDrag entries={entries} onMove={move}><ol className="sequence-track" data-full={remaining === 0 || undefined}>{entries.map((e, i) => <li key={e.key} className="sequence-node">
          {insertBetween(i)}
          <DropBand id={e.key + '-root-before'} half="top" level="root" place={{ parent: null, index: i }} />
          <DropBand id={e.key + '-root-after'} half="bottom" level="root" place={{ parent: null, index: i + 1 }} />
          <div className={cx('sequence-block', isCycle(e) && 'sequence-cycle')}>
            {renderLine(e, i)}
            {isCycle(e) && <div className="sequence-cycle-body" id={'cycle-steps-' + e.key} hidden={compact && !openCycles[e.key]}>
              {(!compact || openCycles[e.key]) && <>
                <ol className="sequence-track" data-full={remaining < tours(e) || undefined}>{e.steps.map((s, j) => <li key={s.key} className="sequence-node">{insertBetween(j, e)}{renderLine(s, j, e)}</li>)}</ol>
                <div className="cycle-tools">{remaining >= tours(e) && addButton(e)}
                  <DropBand id={e.key + '-inside-last'} half="top" level="step" place={{ parent: e.key, index: e.steps.length }} />
                </div>
              </>}
            </div>}
          </div>
        </li>)}</ol></SequenceDrag>
        {entries.length > 6 && remaining > 0 && <div className="sequence-tail">{addButton()}</div>}
      </>}
    {remaining === 0 && <p className="mt-2 text-footnote text-label-2">120 segments maximum, répétitions comprises.</p>}
    {moveError && <p role="alert" className="mt-2 text-footnote text-red">{moveError}</p>}
    {moved && <div className="sequence-undo"><span>{moved.message}</span><button type="button" onClick={() => {
      setList(moved.previous); setAnnouncement('Déplacement annulé.')
    }}><Undo2 size={15} />Annuler</button></div>}
    {removed && <div className="sequence-undo"><span>Bloc retiré · {label(removed.entry)}</span><button type="button" onClick={() => {
      const container = owner(removed.parent)
      const siblings = container?.steps ?? entries
      setList(siblings.toSpliced(removed.index, 0, removed.entry), container)
      setAnnouncement('Bloc rétabli.')
    }}><Undo2 size={15} />Annuler</button></div>}
    <span role="status" className="sr-only">{announcement}</span>
    {choosing && <MoveSheet entries={entries} entry={choosing} onMove={move} onClose={() => {
      setChoosing(undefined)
      requestAnimationFrame(() => document.getElementById('edit-block-' + choosing.key)?.focus())
    }} />}
    {panel && <Sheet key={panel.type} open onClose={close}
      title={panel.type === 'add' ? parent ? 'Ajouter au cycle' : 'Ajouter un bloc'
        : panel.type === 'group' ? 'Répéter des blocs' : editing ? label(editing) : 'Bloc'}
      footer={panel.type === 'add' ? undefined : panel.type === 'group' ? <Button className="w-full" disabled={!groupOptions.length} onClick={() => {
        const length = groupEnd - selectedIndex + 1
        const cycle = cycleEntry(groupOptions.slice(0, length), 2)
        setList(entries.toSpliced(selectedIndex, length, cycle))
        setCycleOpen(cycle.key, true)
        focusKey.current = cycle.key
        setPanel({ type: 'edit', parent: null, key: cycle.key })
      }}>Créer la répétition</Button> : <Button className="w-full" onClick={close}>Terminé</Button>}>
      {panel.type === 'add' && <><p className="mb-3 text-subhead text-label-2">{insertionContext(list, panel.index)}</p>
        <Palette cycle={!!parent} available={Math.floor(remaining / tours(parent))} onPick={phase => insert(phase, panel.index, parent)} /></>}
      {panel.type === 'edit' && editing && <><p className="mb-3 text-footnote text-label-2">{parent ? `Étape ${selectedIndex + 1} du cycle` : `Bloc ${selectedIndex + 1} de la séance`}</p>
        <BlockFields entry={editing} maxRepeat={isCycle(editing) ? maxRepeat(editing) : 1}
          onChange={next => setList(list.toSpliced(selectedIndex, 1, next), parent)}
          errorAt={field => issues.find(issue => JSON.stringify(issue.path) === JSON.stringify([...path(selectedIndex, parent), field]))?.message} /></>}
      {panel.type === 'group' && <><p className="mb-3 text-subhead text-label-2">À partir du bloc {selectedIndex + 1}, choisissez le dernier bloc à répéter.</p>
        <fieldset className="sequence-range"><legend className="sr-only">Dernier bloc de la répétition</legend>{groupOptions.map((e, j) =>
          <label key={e.key}><input type="radio" name="cycle-end" checked={groupEnd === selectedIndex + j} onChange={() => setGroupEnd(selectedIndex + j)} />
            <span>Bloc {selectedIndex + j + 1} · {label(e)}</span><span className="num">{time(seconds(e))}</span></label>)}</fieldset></>}
    </Sheet>}
  </section>
}
