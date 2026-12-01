import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown, Minus, Plus, Repeat as RepeatIcon, Sparkles, Trash2 } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { Page } from '../components/Shell'
import { Button, cx, Group, Segmented, StatGrid } from '../components/ui'
import { Menu } from '../components/Menu'
import { WorkoutError, WorkoutLoading, WorkoutSummary } from '../components/WorkoutSummary'
import { errorMessage, isRecord } from '../lib/api'
import { clock, dec1 } from '../lib/format'
import { href, navigate } from '../lib/router'
import { GOALS, LEVELS, isWorkoutInput, isHard, isRepeat, KIND_LABEL, readWorkout, saveWorkout, usePreview, type Goal, type Level, type Item, type LoadState, type Step, type Workout, type WorkoutInput } from '../lib/workouts'
import { acceptWorkoutProposal, readWorkoutProposal, type WorkoutProposal } from '../lib/coach'
import { WorkoutDifferences } from '../components/WorkoutProposal'

type TextFields = Record<string, string>
const FieldDraft = createContext<{ fields: TextFields; remember: (key: string, value: string | null) => void } | null>(null)

/** Le texte saisi reste visible, même invalide. Aucun retour silencieux à l'ancienne valeur. */
function NumberField({ value, onChange, step, label, unit, error, prefix = '' }: {
  prefix?: string
  value: number; onChange: (value: number) => void; step: number; label: string; unit: string; error?: string
}) {
  const errorId = useId()
  const context = useContext(FieldDraft)
  const fieldKey = prefix + label
  const draft = context?.fields[fieldKey]
  const setDraft = (text: string | null) => context?.remember(fieldKey, text)
  const formatted = Number.isFinite(value) ? String(Number(value.toFixed(4))).replace('.', ',') : ''
  const adjust = (delta: number) => {
    setDraft(null)
    onChange(Number(((Number.isFinite(value) ? value : 0) + delta).toFixed(4)))
  }
  return <div className="g-row pl-4">
    <div className="row-sep flex min-h-[52px] items-center gap-2 py-1 pr-3">
      <span className="min-w-0 flex-1 text-body">{label}</span>
      <label className="flex shrink-0 items-baseline gap-1">
        <input aria-label={`${label} (${unit})`} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} inputMode="decimal" value={draft ?? formatted}
          onFocus={e => e.target.select()}
          onChange={e => {
            const text = e.target.value
            setDraft(text)
            onChange(text.trim() && /^\d*(?:[.,]\d*)?$/.test(text) ? Number(text.replace(',', '.')) : NaN)
          }}
          onBlur={() => { if (Number.isFinite(value) && draft === formatted) setDraft(null) }}
          className={cx('num h-11 w-14 rounded-[8px] bg-transparent text-right text-body font-semibold outline-none focus:bg-fill-3', !!error && 'text-red')} />
        <span className="w-9 text-subhead text-label-2">{unit}</span>
      </label>
      <div className="flex items-center rounded-[8px] bg-fill-3">
        <button type="button" aria-label={`Diminuer ${label}`} onClick={() => adjust(-step)} className="grid size-11 place-items-center rounded-l-[8px] active:bg-fill-2"><Minus size={18} /></button>
        <span className="h-4 w-px bg-sep" />
        <button type="button" aria-label={`Augmenter ${label}`} onClick={() => adjust(step)} className="grid size-11 place-items-center rounded-r-[8px] active:bg-fill-2"><Plus size={18} /></button>
      </div>
    </div>
    {error && <p id={errorId} className="pr-4 pb-3 text-footnote text-red">{error}</p>}
  </div>
}

/** Ligne de liste avec un menu déroulant à droite, à la place d'un sélecteur natif. */
function MenuRow<T extends string>({ title, label, value, options, empty, onChange }: {
  title: string; label: string; value: T | null; options: Record<T, string>; empty?: string; onChange: (value: T | null) => void
}) {
  const entries = Object.entries(options) as [T, string][]
  return <div className="g-row pl-4">
    <div className="row-sep flex min-h-11 items-center gap-3 pr-2">
      <span className="min-w-0 flex-1 text-body">{title}</span>
      <Menu label={`${label} : ${value ? options[value] : empty}`} className="pressable -my-px flex h-11 min-w-0 items-center gap-1 rounded-[8px] px-2 text-body text-label-2 disabled:text-label-3"
        button={<><span className="truncate">{value ? options[value] : empty}</span><ChevronsUpDown size={15} className="shrink-0" /></>}
        items={[...(empty === undefined ? [] : [{ label: empty, checked: value === null, onSelect: () => onChange(null) }, 'separator' as const]),
          ...entries.map(([key, text]) => ({ label: text, checked: value === key, onSelect: () => onChange(key) }))]} />
    </div>
  </div>
}

function StepFields({ value, onChange, errorAt, prefix = '' }: { prefix?: string; value: Step; onChange: (value: Step) => void; errorAt: (field: string) => string | undefined }) {
  return <>
    <MenuRow title="Type" label="Type de bloc" value={value.kind} options={KIND_LABEL} onChange={kind => kind && onChange({ ...value, kind, movement: null })} />
    <NumberField prefix={prefix} label="Durée" unit="min" step={0.5} value={value.sec / 60} error={errorAt('sec')} onChange={v => onChange({ ...value, sec: Number((v * 60).toFixed(4)) })} />
    <NumberField prefix={prefix} label="Vitesse" unit="km/h" step={0.5} value={value.speed} error={errorAt('speed')} onChange={v => onChange({ ...value, speed: v, movement: null })} />
    <NumberField prefix={prefix} label="Pente" unit="%" step={0.5} value={value.incline} error={errorAt('incline')} onChange={v => onChange({ ...value, incline: v })} />
  </>
}

let nextKey = 0
const entry = (value: Item, initiallyOpen = true, fields: TextFields = {}) => ({ key: ++nextKey, value, initiallyOpen, fields })
const newStep = (): Step => ({ kind: 'steady', sec: 300, speed: 5, incline: 0 })

type SavedDraft = { workout: WorkoutInput; fields: TextFields[] }
const drafts = new Map<string, SavedDraft>()
const numericFields = new Set(['sec', 'speed', 'incline', 'repeat'])

function readDraft(key: string) {
  const local = drafts.get(key)
  if (local) return local
  try {
    const raw = sessionStorage.getItem(key)
    const value: unknown = raw && JSON.parse(raw)
    if (isWorkoutInput(value)) return { workout: value, fields: [] }
    if (raw && isRecord(value) && Array.isArray(value.fields) && value.fields.every(f => isRecord(f) && Object.values(f).every(t => typeof t === 'string'))) {
      const revive = (replacement: number) => JSON.parse(raw, (k, v) => numericFields.has(k) && v === 'invalide' ? replacement : v)
      if (isWorkoutInput(revive(0).workout)) return { workout: revive(NaN).workout as WorkoutInput, fields: value.fields as TextFields[] }
    }
  } catch (error) { console.warn('Lecture du brouillon indisponible', error) }
}

function keepDraft(key: string, value?: SavedDraft) {
  if (value) drafts.set(key, value)
  else drafts.delete(key)
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value, (k, v) => numericFields.has(k) && Number.isNaN(v) ? 'invalide' : v))
    else sessionStorage.removeItem(key)
  } catch (error) { console.warn('Le brouillon reste disponible dans cette page', error) }
}

function EditorForm({ profile, source, proposal, imported }: { profile: string; source?: Workout; proposal?: WorkoutProposal; imported?: WorkoutInput }) {
  const initial = proposal?.workout ?? source ?? imported
  const key = `fitness.editor.${location.pathname}.${profile}.${source ? source.id + '.' + source.version : proposal?.id ?? (imported ? 'import.' + JSON.stringify(imported) : 'new')}`
  const [restored] = useState(() => readDraft(key))
  const starting = restored?.workout ?? initial
  const [name, setName] = useState(starting?.name ?? '')
  const [goal, setGoal] = useState<Goal | null>(starting?.goal ?? null)
  const [level, setLevel] = useState<Level | null>(starting?.level ?? null)
  const [entries, setEntries] = useState(() => (starting?.items ?? [newStep()]).map((item, index) => entry(item, index === 0, restored?.fields[index])))
  const [saving, setSaving] = useState(false)
  const [mobileView, setMobileView] = useState<'compose' | 'preview'>('compose')
  const viewSwitch = useRef<HTMLDivElement>(null)
  const changeView = (view: typeof mobileView) => {
    setMobileView(view)
    if (window.scrollY > 0) requestAnimationFrame(() => viewSwitch.current?.scrollIntoView({ block: 'start' }))
  }
  const [error, setError] = useState('')
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const input = { name, items: entries.map(e => e.value), goal, level }
  const { state: preview, retry } = usePreview(profile, input)
  const errorAt = (path: (string | number)[]) => preview.status === 'error'
    ? preview.issues?.find(issue => JSON.stringify(issue.path) === JSON.stringify(path))?.message : undefined
  const inlineError = (path: (string | number)[]) => (path.length === 1 && path[0] === 'name')
    || (path[0] === 'items' && ((path.length === 3 && ['sec', 'speed', 'incline', 'repeat'].includes(String(path[2])))
      || (path.length === 5 && path[2] === 'steps' && ['sec', 'speed', 'incline'].includes(String(path[4])))))
  const dirty = !!imported || entries.some(e => Object.keys(e.fields).length > 0) || JSON.stringify(input) !== JSON.stringify(initial ? { name: initial.name, items: initial.items, goal: initial.goal ?? null, level: initial.level ?? null } : { name: '', items: [newStep()], goal: null, level: null })
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])
  useEffect(() => {
    keepDraft(key, dirty ? { workout: { name, items: entries.map(e => e.value), goal, level }, fields: entries.map(e => e.fields) } : undefined)
  }, [key, name, entries, goal, level, dirty])
  const discard = () => {
    keepDraft(key)
    navigate(proposal ? href.coachConversation(proposal.conversation_id) : href.myWorkouts)
  }
  const rememberField = (entryKey: number, field: string, text: string | null) => setEntries(list => list.map(e => {
    if (e.key !== entryKey || (e.fields[field] ?? null) === text) return e
    const fields = { ...e.fields }
    if (text === null) delete fields[field]
    else fields[field] = text
    return { ...e, fields }
  }))
  const update = (index: number, value: Item) => setEntries(list => list.map((e, i) => {
    if (i !== index) return e
    const fields = isRepeat(value) && isRepeat(e.value) && value.steps.length < e.value.steps.length
      ? Object.fromEntries(Object.entries(e.fields).filter(([field]) => !field.startsWith(value.steps.length + '.'))) : e.fields
    return { ...e, value, fields }
  }))
  const move = (index: number, offset: number) => setEntries(list => {
    const result = [...list]; [result[index], result[index + offset]] = [result[index + offset], result[index]]; return result
  })
  const save = async () => {
    if (saving || preview.status !== 'ok') return
    setSaving(true); setError('')
    try {
      const saved = proposal ? await acceptWorkoutProposal(profile, proposal.id, input) : await saveWorkout(profile, input, source)
      keepDraft(key)
      if (mounted.current) navigate(href.workout(saved.id))
    } catch (e) {
      console.warn('Fitness : enregistrement de séance impossible', e)
      setError(errorMessage(e)); setSaving(false)
    }
  }
  return <Page title={proposal ? 'Modifier la proposition' : source ? 'Modifier la séance' : 'Nouvelle séance'} subtitle={imported ? 'Importée depuis Foulée' : source ? `Version ${source.version} · ${source.name}` : undefined} showAvatar={false} back={{ label: proposal ? 'Coach' : source ? 'Fiche' : 'Mes séances', href: proposal ? href.coachConversation(proposal.conversation_id) : source ? href.workout(source.id) : href.myWorkouts }}
    trailing={<button className="pressable h-11 text-headline text-accent disabled:text-label-3" disabled={saving || preview.status !== 'ok' || (!dirty && !proposal)}
      onClick={() => void save()}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>}>
    {dirty && <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 border-b border-sep text-footnote text-label-2">
      <span>{restored ? 'Brouillon repris' : 'Brouillon dans cet onglet'}</span>
      <button type="button" disabled={saving} onClick={discard} className="min-h-11 text-subhead text-accent">Abandonner le brouillon</button>
    </div>}
    {error && <p role="alert" className="mb-4 rounded-xl bg-red/15 px-4 py-3 text-subhead text-red">{error}</p>}
    <div ref={viewSwitch} className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-20 mb-4 scroll-mt-[calc(3rem+env(safe-area-inset-top))] bg-bg py-1 desk:hidden">
      <Segmented label="Éditeur de séance" value={mobileView} onChange={changeView}
        options={[{ value: 'compose', label: 'Composition' }, { value: 'preview', label: 'Aperçu' }]} />
    </div>
    <fieldset disabled={saving} className="grid min-w-0 gap-7 desk:grid-cols-[minmax(0,1fr)_minmax(280px,380px)] desk:items-start">
      <div className={cx('min-w-0 desk:col-start-1 desk:row-start-1 desk:block', mobileView === 'preview' && 'hidden')}>
        <label className="block overflow-hidden rounded-[16px] bg-surface focus-within:ring-1 focus-within:ring-accent">
          <span className="block px-4 pt-3 text-footnote font-semibold text-label-2">Nom de la séance</span>
          <input autoComplete="off" maxLength={80} aria-label="Nom de la séance" aria-invalid={!!errorAt(['name'])} value={name} onChange={e => setName(e.target.value)}
            className="h-11 w-full bg-transparent px-4 text-headline outline-none placeholder:font-normal placeholder:text-label-2" placeholder="Ex. Marche du dimanche" />
          {errorAt(['name']) && <span className="block px-4 pb-3 text-footnote text-red">{errorAt(['name'])}</span>}
        </label>
        <Group className="mt-3">
          <MenuRow title="Objectif" label="Objectif de la séance" value={goal} options={GOALS} empty="Non renseigné" onChange={setGoal} />
          <MenuRow title="Niveau" label="Niveau de la séance" value={level} options={LEVELS} empty="Non renseigné" onChange={setLevel} />
        </Group>
      </div>
      <div className={cx('min-w-0 content-start gap-2 desk:col-start-1 desk:row-start-2 desk:grid', mobileView === 'preview' ? 'hidden' : 'grid')}>
        <h2 className="mb-1 text-title2">Blocs <span className="text-subhead text-label-2">{entries.length}</span></h2>
        {entries.map(({ key, value: item, initiallyOpen, fields }, i) => <FieldDraft.Provider key={key}
          value={{ fields, remember: (field, text) => rememberField(key, field, text) }}>
          <details open={initiallyOpen} className="editor-block group rounded-[16px] bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
            <span className={cx('num grid size-8 shrink-0 place-items-center rounded-lg text-footnote font-semibold', !isRepeat(item) && isHard(item.kind) ? 'bg-accent/12 text-accent' : 'bg-fill-3')}>{i + 1}</span>
            <span className="min-w-0 flex-1">
              <strong className="block text-subhead">{isRepeat(item) ? `Répéter ${Number.isFinite(item.repeat) ? item.repeat : '—'} fois` : KIND_LABEL[item.kind]}</strong>
              <span className="num text-footnote text-label-2">{isRepeat(item) ? `${item.steps.length} bloc${item.steps.length > 1 ? 's' : ''} par répétition`
                : [Number.isFinite(item.sec) ? clock(item.sec) : '—', `${Number.isFinite(item.speed) ? dec1(item.speed) : '—'} km/h`, `${Number.isFinite(item.incline) ? dec1(item.incline) : '—'} %`].join(' · ')}</span>
              {preview.status === 'error' && preview.issues?.some(issue => issue.path[0] === 'items' && issue.path[1] === i) &&
                <span className="block text-footnote text-red">Bloc à corriger</span>}
            </span>
            <ChevronDown size={18} aria-hidden className="shrink-0 text-label-2 group-open:rotate-180" />
          </summary>
          <div className="flex items-center justify-between border-t border-sep px-4">
            <span className="text-footnote text-label-2">Ordre du bloc</span>
            <div className="flex shrink-0">
              <button aria-label={`Monter le bloc ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)} className="grid size-11 place-items-center text-label-2 disabled:text-label-3"><ArrowUp size={17} /></button>
              <button aria-label={`Descendre le bloc ${i + 1}`} disabled={i === entries.length - 1} onClick={() => move(i, 1)} className="grid size-11 place-items-center text-label-2 disabled:text-label-3"><ArrowDown size={17} /></button>
              <button aria-label={`Supprimer le bloc ${i + 1}`} onClick={() => setEntries(list => list.filter(e => e.key !== key))} className="grid size-11 place-items-center text-label-2 hover:text-red"><Trash2 size={17} /></button>
            </div>
          </div>
          <div className="overflow-hidden rounded-[16px] bg-surface">
            {isRepeat(item) ? <>
              <NumberField label="Répéter" unit="fois" step={1} value={item.repeat} error={errorAt(['items', i, 'repeat'])} onChange={repeat => update(i, { ...item, repeat })} />
              {item.steps.map((step, j) => <div key={j} className="border-t-8 border-bg">
                <p className="flex items-center gap-2 px-4 pt-2.5 text-footnote font-semibold text-label-2">
                  <span aria-hidden className={cx('h-3 w-1 rounded-full', isHard(step.kind) ? 'bg-accent' : 'bg-[#636366]')} />Bloc {j + 1}
                </p>
                <StepFields prefix={j + '.'} value={step} errorAt={field => errorAt(['items', i, 'steps', j, field])} onChange={value => update(i, { ...item, steps: item.steps.map((s, k) => k === j ? value : s) })} />
              </div>)}
              <div className="flex flex-wrap gap-1 border-t-8 border-bg p-2">
                <Button variant="plain" size="md" onClick={() => update(i, { ...item, steps: [...item.steps, newStep()] })}>Ajouter un bloc</Button>
                {item.steps.length > 1 && <Button variant="plain" size="md" onClick={() => update(i, { ...item, steps: item.steps.slice(0, -1) })}>Retirer le dernier</Button>}
              </div>
            </> : <StepFields value={item} errorAt={field => errorAt(['items', i, field])} onChange={value => update(i, value)} />}
          </div>
        </details></FieldDraft.Provider>)}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="gray" size="md" disabled={entries.length >= 120} onClick={() => setEntries(list => [...list, entry(newStep())])}><Plus size={18} />Ajouter un bloc</Button>
          <Button variant="gray" size="md" disabled={entries.length >= 120} onClick={() => setEntries(list => [...list, entry({ repeat: 3, steps: [newStep(), { kind: 'recover', sec: 60, speed: 4, incline: 0 }] })])}><RepeatIcon size={18} />Répétition</Button>
        </div>
      </div>
      <aside className={cx('min-w-0 desk:sticky desk:top-16 desk:col-start-2 desk:row-span-2 desk:row-start-1 desk:block', mobileView === 'compose' && 'hidden')} aria-label="Aperçu">
        <h2 className="mb-3 text-title2">Aperçu de la séance</h2>
        {preview.status === 'ok' ? <WorkoutSummary data={preview.data} editing compact /> : <>
          <StatGrid compact stats={['Durée', 'Distance', 'Kcal actives', 'Dénivelé équiv.'].map(label => ({ label, value: null, color: '' }))} />
          {/* Les erreurs de champ s'affichent sous leur champ ; ici, seulement l'état et les erreurs sans champ. */}
          {preview.status === 'error' ? preview.issues?.length && preview.issues.every(issue => inlineError(issue.path)) ?
            <button type="button" onClick={() => changeView('compose')} className="mt-2 min-h-11 text-subhead text-accent desk:hidden">Corriger les champs de la composition</button> : <>
            <p role="alert" className="mt-3 px-4 text-footnote text-red">{preview.message}</p>
            <button onClick={retry} className="min-h-11 px-4 text-footnote text-accent">Vérifier à nouveau</button>
          </> : <p role="status" className="mt-3 px-4 text-footnote text-label-2">Calcul de l’aperçu…</p>}
        </>}
        <p className="mt-3 px-4 text-footnote text-label-2">Jusqu’à 120 segments · 1–16 km/h · pente 0–10 %</p>
        {source && <p className="mt-1 px-4 text-footnote text-label-2">La version {source.version} sera conservée.</p>}
        {proposal?.base && preview.status === 'ok' && <WorkoutDifferences before={proposal.base} after={preview.data} />}
        {source && <div className="mt-3 px-4">
          <a aria-disabled={dirty || saving} href={dirty || saving ? undefined : href.coachAdjust(source.id, source.version)}
            className={cx('inline-flex min-h-11 items-center gap-1.5 text-subhead', dirty || saving ? 'text-label-3' : 'text-accent')}><Sparkles size={16} />Ajuster avec ChatGPT</a>
          {dirty && <p className="mt-2 text-footnote text-label-2">Enregistrez vos changements avant de demander un ajustement.</p>}
        </div>}
      </aside>
    </fieldset>
  </Page>
}

export function Editor({ profile, id, proposalId, imported }: { profile: string; id?: string; proposalId?: string; imported?: WorkoutInput }) {
  const [source, setSource] = useState<LoadState<Workout>>({ status: 'loading' })
  const [proposal, setProposal] = useState<LoadState<WorkoutProposal>>({ status: 'loading' })
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!proposalId) return
    let active = true; setProposal({ status: 'loading' })
    readWorkoutProposal(profile, proposalId).then(data => { if (active) setProposal({ status: 'ok', data }) })
      .catch(e => { if (active) setProposal({ status: 'error', message: errorMessage(e) }) })
    return () => { active = false }
  }, [profile, proposalId, revision])
  useEffect(() => {
    if (!id) return
    let active = true
    setSource({ status: 'loading' })
    readWorkout(profile, id).then(data => { if (active) setSource({ status: 'ok', data }) }).catch(e => {
      if (active) { console.warn('Fitness : lecture de séance impossible', e); setSource({ status: 'error', message: errorMessage(e) }) }
    })
    return () => { active = false }
  }, [profile, id, revision])
  if (proposalId) {
    if (proposal.status === 'ok' && proposal.data.status === 'pending') return <EditorForm profile={profile} proposal={proposal.data} />
    return <Page title="Proposition" back={{ label: 'Coach', href: href.coach }}>
      {proposal.status === 'loading' ? <WorkoutLoading /> : <WorkoutError message={proposal.status === 'error' ? proposal.message : 'Cette proposition a déjà été enregistrée ou ignorée.'} retry={() => setRevision(v => v + 1)} />}
    </Page>
  }
  if (!id) return <EditorForm profile={profile} imported={imported} />
  if (source.status === 'ok') return <EditorForm profile={profile} source={source.data} />
  return <Page title="Modifier" back={{ label: 'Séances', href: href.library }}>
    {source.status === 'loading' ? <WorkoutLoading /> : <WorkoutError message={source.message} retry={() => setRevision(v => v + 1)} />}
  </Page>
}
