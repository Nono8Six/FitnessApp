import './editor/editor.css'
import { ChartNoAxesColumn, Check, PencilLine, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Page } from '../components/Shell'
import { Button, cx, Segmented } from '../components/ui'
import { WorkoutError, WorkoutLoading, WorkoutSummary } from '../components/WorkoutSummary'
import { errorMessage, isRecord } from '../lib/api'
import { href, navigate } from '../lib/router'
import { GOAL_SHORT, LEVELS, isWorkoutInput, readWorkout, saveWorkout, usePreview, type Goal, type Level, type LoadState, type Workout, type WorkoutInput } from '../lib/workouts'
import { acceptWorkoutProposal, readWorkoutProposal, type WorkoutProposal } from '../lib/coach'
import { WorkoutDifferences } from '../components/WorkoutProposal'
import { MenuRow } from './editor/BlockFields'
import { readEntry, toFields, toItem, type TextFields } from './editor/sequence'
import { WorkoutSequence } from './editor/WorkoutSequence'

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
      const revive = (replacement: number) => JSON.parse(raw, (k, v) => {
        if (numericFields.has(k) && v === 'invalide') return replacement
        // Anciens brouillons : un nombre de tours décimal doit rester modifiable après rechargement.
        if (k === 'repeat' && typeof v === 'number' && !Number.isInteger(v)) return replacement
        return v
      })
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
  const [entries, setEntries] = useState(() => (starting?.items ?? []).map((item, index) => readEntry(item, restored?.fields[index])))
  const [nameTouched, setNameTouched] = useState(false)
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
  const input = { name, items: entries.map(toItem), goal, level }
  const fields = entries.map(toFields)
  const { state: preview, retry } = usePreview(profile, { ...input, name: name.trim() ? name : 'Séance sans nom' }, entries.length > 0)
  const errorAt = (path: (string | number)[]) => preview.status === 'error'
    ? preview.issues?.find(issue => JSON.stringify(issue.path) === JSON.stringify(path))?.message : undefined
  const nameError = errorAt(['name']) ?? (nameTouched && !name.trim() ? 'Donnez un nom à la séance pour l’enregistrer.' : undefined)
  const nameHint = nameError ?? (!name.trim() && entries.length ? 'Donnez un nom à la séance pour l’enregistrer.' : undefined)
  const inlineError = (path: (string | number)[]) => (path.length === 1 && path[0] === 'name')
    || (path[0] === 'items' && ((path.length === 3 && ['sec', 'speed', 'incline', 'repeat'].includes(String(path[2])))
      || (path.length === 5 && path[2] === 'steps' && ['sec', 'speed', 'incline'].includes(String(path[4])))))
  const fieldIssuesOnly = preview.status === 'error' && !!preview.issues?.length && preview.issues.every(issue => inlineError(issue.path))
  const dirty = !!imported || fields.some(f => Object.keys(f).length > 0) || JSON.stringify(input) !== JSON.stringify(initial ? { name: initial.name, items: initial.items, goal: initial.goal ?? null, level: initial.level ?? null } : { name: '', items: [], goal: null, level: null })
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])
  useEffect(() => {
    keepDraft(key, dirty ? { workout: { name, items: entries.map(toItem), goal, level }, fields: entries.map(toFields) } : undefined)
  }, [key, name, entries, goal, level, dirty])
  const discard = () => {
    keepDraft(key)
    navigate(proposal ? href.coachConversation(proposal.conversation_id) : href.myWorkouts)
  }
  const save = async () => {
    if (saving || !name.trim() || !entries.length || preview.status !== 'ok') return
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
  return <Page title={proposal ? 'Modifier la proposition' : source ? 'Modifier la séance' : 'Nouvelle séance'} subtitle={imported ? 'Importée depuis Foulée' : source ? `La version ${source.version} sera conservée.` : undefined} showAvatar={false} back={{ label: proposal ? 'Coach' : source ? 'Fiche' : 'Mes séances', href: proposal ? href.coachConversation(proposal.conversation_id) : source ? href.workout(source.id) : href.myWorkouts }}
    trailing={<Button size="sm" disabled={saving || !name.trim() || !entries.length || preview.status !== 'ok' || (!dirty && !proposal)}
      onClick={() => void save()}><Check size={16} aria-hidden />{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>}>
    {restored && dirty && <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 text-footnote text-label-2">
      <span>Brouillon repris</span>
      <button type="button" disabled={saving} onClick={discard} className="min-h-11 text-subhead text-accent">Abandonner le brouillon</button>
    </div>}
    {error && <p role="alert" className="mb-4 rounded-xl bg-red/15 px-4 py-3 text-subhead text-red">{error}</p>}
    <div ref={viewSwitch} className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-20 mb-4 scroll-mt-[calc(3rem+env(safe-area-inset-top))] bg-bg py-1 desk:hidden">
      <Segmented label="Éditeur de séance" value={mobileView} onChange={changeView}
        options={[{ value: 'compose', label: 'Composition' }, { value: 'preview', label: 'Aperçu' }]} />
    </div>
    <fieldset disabled={saving} className="editor-workspace">
      <div className={cx('min-w-0 desk:block', mobileView === 'preview' && 'hidden')}>
        <div className="editor-identity">
          <label className="editor-name">
            <span>Nom de la séance <PencilLine size={15} aria-hidden /></span>
            <textarea autoComplete="off" rows={2} maxLength={80} aria-label="Nom de la séance" aria-invalid={!!nameError} aria-describedby={nameHint ? 'workout-name-hint' : undefined}
              onBlur={() => setNameTouched(true)} value={name} onChange={e => setName(e.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }}
              placeholder="Ex. Marche du dimanche" />
            {nameHint && <small id="workout-name-hint" className={nameError ? 'text-red' : 'text-label-2'}>{nameHint}</small>}
          </label>
          <div className="editor-metadata">
            <MenuRow field title="Objectif" label="Objectif de la séance" value={goal} options={GOAL_SHORT} empty="Non renseigné" onChange={setGoal} />
            <MenuRow field title="Niveau" label="Niveau de la séance" value={level} options={LEVELS} empty="Non renseigné" onChange={setLevel} />
          </div>
        </div>
        <WorkoutSequence entries={entries} onChange={setEntries} issues={preview.status === 'error' ? preview.issues : undefined} />
        {entries.length > 0 && preview.status === 'error' && !fieldIssuesOnly &&
          <div className="desk:hidden"><WorkoutError message={preview.message} retry={retry} /></div>}
        {!restored && dirty && <div className="mt-3 flex items-center justify-between gap-2 text-footnote text-label-2">
          <span>Brouillon dans cet onglet</span><button type="button" className="min-h-11" onClick={discard}>Abandonner le brouillon</button>
        </div>}
      </div>
      <aside className={cx('editor-preview min-w-0 desk:block', mobileView === 'compose' && 'hidden')} aria-label="Aperçu">
        <h2 className="mb-3 text-title2">Prévisions</h2>
        {!entries.length ? <div className="editor-preview-empty"><ChartNoAxesColumn size={28} aria-hidden /><p>Ajoutez un premier bloc pour afficher les prévisions.</p></div>
          : preview.status === 'ok' ? <WorkoutSummary data={preview.data} editing compact />
          : preview.status === 'error' ? fieldIssuesOnly ? <div className="editor-preview-empty">
              <p>Prévisions disponibles après correction des champs.</p>
              <button type="button" onClick={() => changeView('compose')} className="min-h-11 text-subhead text-accent desk:hidden">Revenir à la composition</button>
            </div> : <WorkoutError message={preview.message} retry={retry} />
          : <div className="editor-preview-empty" role="status"><ChartNoAxesColumn className="animate-pulse" size={28} aria-hidden /><p>Calcul des prévisions…</p></div>}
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
