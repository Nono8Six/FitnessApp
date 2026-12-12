import { recordingBrief, type RecordedBrief } from '../lib/recordings'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, BookOpen, CalendarDays, ChevronRight, History, List, Maximize2, Square, SquarePen, Target } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { CoachIcon, LibraryIcon } from '../components/Icons'
import { Page } from '../components/Shell'
import { Button, cx, Glyph, Group, Row, SearchField, Segmented, Sheet, Tile } from '../components/ui'
import { errorMessage } from '../lib/api'
import { readChatGPT, type ChatGPTState } from '../lib/chatgpt'
import { archiveConversation, createConversation, MAX_COACH_MESSAGE_LENGTH, readConversations, readTurns, sendMessage, stopTurn, type Conversation, type PageData, type Proposal, type Turn, type WorkoutTarget } from '../lib/coach'
import { href } from '../lib/router'
import { useServer } from '../lib/server'
import { ChatGPTSettings } from './ChatGPTSettings'
import { CoachMemory } from './CoachMemory'
import { WorkoutProposalCard } from '../components/WorkoutProposal'
import { CoachQuestions } from '../components/CoachQuestions'
import { CoachGoalProposal } from '../components/CoachGoalProposal'

const empty = <T,>(): PageData<T> => ({ items: [], total: 0, next_offset: null, partial: false })
const date = (value: string) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const count = new Intl.NumberFormat('fr-FR')
const completeMessageClass = 'whitespace-pre-wrap [overflow-wrap:anywhere] text-body'

function UserMessage({ text }: { text: string }) {
  const bubble = 'max-w-[85%] rounded-[20px] rounded-br-[6px] bg-surface-2 px-4 py-2.5'
  if (text.length <= 1000 && text.split('\n', 13).length <= 12) {
    return <p className={cx(bubble, completeMessageClass)}>{text}</p>
  }
  return <details className={cx('group', bubble)}>
    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <span className={cx('line-clamp-3 group-open:hidden', completeMessageClass)}>{text.slice(0, 400)}</span>
      <span className="flex min-h-11 items-center gap-1 text-subhead text-accent">
        <span className="group-open:hidden">Afficher le message complet</span>
        <span className="hidden group-open:inline">Réduire le message</span>
        <ChevronRight size={15} className="shrink-0 group-open:rotate-90" />
      </span>
    </summary>
    <p className={completeMessageClass}>{text}</p>
  </details>
}
/** Date courte de liste, comme Messages : heure aujourd'hui, « Hier », jour de la semaine, puis date. */
function when(value: string) {
  const d = new Date(value), now = new Date()
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000)
  if (days <= 0) return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  if (days === 1) return 'Hier'
  if (days < 7) return d.toLocaleDateString('fr-FR', { weekday: 'long' })
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}
// getRandomValues fonctionne aussi sur l'adresse HTTP du PC depuis le téléphone.
const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, '0')).join('')
function stored(key: string) { try { return sessionStorage.getItem(key) ?? '' } catch { return '' } }
function remember(key: string, value: string) { try { sessionStorage.setItem(key, value) } catch { /* La saisie reste en mémoire si le navigateur refuse le stockage. */ } }
/** Clavier physique : Entrée envoie, Maj+Entrée va à la ligne. Au toucher, Entrée reste un retour à la ligne. */
const finePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches

const goalStarter = 'Aide-moi à définir mon objectif et à choisir comment suivre ma progression.'
const SUGGESTIONS = [
  { label: 'Définir mon objectif', draft: goalStarter, Icon: Target },
  { label: 'Préparer une séance', draft: 'Crée une séance : ', Icon: LibraryIcon },
  { label: 'Choisir mon effort du jour', draft: 'Que me conseilles-tu aujourd’hui ?', Icon: CalendarDays },
  { label: 'Retrouver le dernier conseil', draft: 'Qu’avais-tu conseillé la dernière fois ?', Icon: History },
]

function IconButton({ label, onClick, disabled, children, className }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode; className?: string }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
    className={cx('pressable grid size-11 shrink-0 place-items-center rounded-full bg-fill-3 text-label disabled:text-label-3', className)}>{children}</button>
}

export function Coach({ profile, target, conversationId, createWorkout, goalAction, reportId }: { profile: string; reportId?: string; target?: WorkoutTarget; conversationId?: string; createWorkout?: boolean; goalAction?: 'define' | 'progress' }) {
  const [sourceId, setSourceId] = useState(reportId), [source, setSource] = useState<RecordedBrief>()
  const [sourceError, setSourceError] = useState(''), [attempt, retrySource] = useState(0)
  useEffect(() => {
    if (!sourceId) return
    let current = true
    setSourceError('')
    recordingBrief(profile, sourceId).then(value => { if (current) setSource(value) })
      .catch(e => { if (current) setSourceError(errorMessage(e)) })
    return () => { current = false }
  }, [profile, sourceId, attempt])
  const server = useServer()
  const [settings, setSettings] = useState(false)
  const newDraft = `fitness.coach.draft.${profile}`
  const conversationDraft = (id: string) => `${newDraft}.conversation.${id}`
  const [draftKey, setDraftKey] = useState(() => reportId ? `fitness.coach.report.${profile}.${reportId}`
    : target ? `${newDraft}.workout.${target.workout_id}.${target.version}` : createWorkout ? `${newDraft}.create`
    : goalAction === 'define' ? `fitness.coach.define-draft.${profile}` : goalAction === 'progress' ? `fitness.coach.goal-draft.${profile}`
    : conversationId ? conversationDraft(conversationId) : newDraft)
  const definingGoal = goalAction === 'define' && draftKey === `fitness.coach.define-draft.${profile}`
  const [draft, setDraft] = useState(() => stored(draftKey) || (target ? 'Ajuste cette séance : ' : createWorkout ? 'Crée une séance : '
    : reportId ? 'Que retenir de cette séance pour la prochaine sortie ?' : goalAction === 'define' ? goalStarter : goalAction === 'progress' ? 'Où j’en suis par rapport à mon objectif ?' : ''))
  const [workoutTarget, setWorkoutTarget] = useState(target)
  const [conversations, setConversations] = useState<PageData<Conversation>>(empty)
  const [conversation, setConversation] = useState<string>('')
  const [current, setCurrent] = useState<Conversation>()
  const [archivedView, setArchivedView] = useState(false)
  const [turns, setTurns] = useState<PageData<Turn>>(empty)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState('')
  const [olderBusy, setOlderBusy] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [listBusy, setListBusy] = useState(true)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [connection, setConnection] = useState<ChatGPTState>()
  const [connectionError, setConnectionError] = useState('')
  const [history, setHistory] = useState(false)
  const [memory, setMemory] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [proposal, setProposal] = useState<{ value: Proposal; turn: string; index: number }>()
  const [notice, setNotice] = useState<{ text: string; undo?: Conversation }>()
  const [below, setBelow] = useState(false)
  const mounted = useRef(true)
  const busy = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const request = useRef<{ text: string; id: string } | null>(null)
  const readGeneration = useRef(0)
  const openId = useRef('')
  const listGeneration = useRef(0)
  const follow = useRef(true)
  const end = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const active = turns.items.find(t => t.status === 'running')
  const locked = sending || !!active
  const draftText = draft.trim()
  const reference = sourceId && source ? `\n\nBilan de référence · ${source.name} · ${href.report(sourceId)}` : ''
  const draftLength = Array.from(draftText + reference).length
  const draftTooLong = draftLength > MAX_COACH_MESSAGE_LENGTH
  const draftCount = `${count.format(draftLength)} / ${count.format(MAX_COACH_MESSAGE_LENGTH)} caractères`
  const draftWarning = draftTooLong ? `Retirez ${count.format(draftLength - MAX_COACH_MESSAGE_LENGTH)} caractère${draftLength - MAX_COACH_MESSAGE_LENGTH > 1 ? 's' : ''} pour envoyer le message.` : ''
  const unavailable = !!connectionError || !connection || connection.state !== 'connected' || !connection.plan_enabled || !connection.selected_model
    || !!connection.issue && !['renewal_missing', 'network', 'unavailable'].includes(connection.issue.code)
  const blocked = !!sourceId && !source || unavailable || !!readError
  const sendDisabled = !draftText || draftTooLong || locked || blocked || loading || reading
  const emptyOffline = !loading && !reading && !turns.items.length && !!connection && unavailable && !connectionError
  const connectionMessage = !connection ? 'Vérification de ChatGPT…'
    : connection.issue?.message ?? (connection.state !== 'connected' ? 'Connectez ChatGPT depuis les Réglages sur le PC.'
      : !connection.plan_enabled ? 'Autorisez l’utilisation du forfait depuis le PC.'
      : !connection.selected_model ? 'Choisissez votre modèle dans les Réglages.' : '')
  const changeDraft = (value: string) => { setDraft(value); remember(draftKey, value); if (request.current?.text !== value.trim()) request.current = null }

  const restoreDraft = (key: string) => {
    request.current = null
    setDraftKey(key)
    setDraft(stored(key))
  }
  const reloadList = async (offset = 0) => {
    const generation = ++listGeneration.current
    setListBusy(true); setHistoryError('')
    try {
      const result = await readConversations(profile, query, offset, archivedView)
      if (!mounted.current || generation !== listGeneration.current) return
      setConversations(old => offset ? { ...result, items: [...old.items, ...result.items] } : result)
      return result
    } catch (e) {
      if (mounted.current && generation === listGeneration.current) setHistoryError(errorMessage(e))
    } finally {
      if (mounted.current && generation === listGeneration.current) setListBusy(false)
    }
  }
  const open = async (c: Conversation) => {
    const generation = ++readGeneration.current
    openId.current = c.id
    restoreDraft(conversationDraft(c.id)); setOlderBusy(false)
    setSourceId(undefined); setSource(undefined); setWorkoutTarget(undefined); setHistory(false); setConversation(c.id); setCurrent(c); remember(`fitness.coach.current.${profile}`, c.id)
    window.history.replaceState(null, '', href.coachConversation(c.id))
    setTurns(empty()); setReading(true); setReadError(''); setError(''); follow.current = true
    try { const data = await readTurns(profile, c.id); if (mounted.current && generation === readGeneration.current) { setTurns(data); setCurrent(data.conversation) } }
    catch (e) { if (mounted.current && generation === readGeneration.current) setReadError(errorMessage(e)) }
    finally { if (mounted.current && generation === readGeneration.current) setReading(false) }
  }
  const startNew = () => {
    openId.current = ''; setReading(false); setReadError('')
    setSourceId(undefined); setSource(undefined); setWorkoutTarget(undefined)
    readGeneration.current++; setHistory(false); setConversation(''); setCurrent(undefined); setTurns(empty()); setError(''); setOlderBusy(false)
    restoreDraft(newDraft)
    remember(`fitness.coach.current.${profile}`, 'new')
    window.history.replaceState(null, '', href.coach)
    composer.current?.focus()
  }
  const refreshTurns = async (id: string) => {
    if (!id || id !== openId.current || busy.current) return
    const generation = readGeneration.current
    const stillOpen = () => mounted.current && generation === readGeneration.current && !busy.current
    try {
      const data = await readTurns(profile, id)
      if (stillOpen()) setTurns(data)
    } catch (e) {
      if (stillOpen()) setError(errorMessage(e))
    }
  }
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; controller.current?.abort() }
  }, [profile])
  useEffect(() => {
    const initial = loading
    setConversations(empty()); setListBusy(true); setHistoryError('')
    let current = true
    const timer = window.setTimeout(async () => {
      const data = await reloadList()
      if (!current || !initial) return
      setLoading(false)
      if (target || createWorkout || goalAction || reportId || readGeneration.current) return
      if (conversationId) {
        void open({ id: conversationId, title: 'Conversation de la séance', created_at: '', updated_at: '', archived_at: null })
        return
      }
      const previous = stored(`fitness.coach.current.${profile}`)
      if (previous === 'new' || !data || stored(newDraft)) return
      const found = data.items.find(c => c.id === previous) ?? data.items[0]
      if (found) void open(found)
    }, initial ? 0 : 200)
    return () => { current = false; listGeneration.current++; window.clearTimeout(timer) }
  }, [profile, query, archivedView])
  useEffect(() => {
    if (settings) return
    let current = true
    let timer: number
    const check = async () => {
      try {
        const value = await readChatGPT()
        if (current) { setConnection(value); setConnectionError('') }
      } catch (e) { if (current) setConnectionError(errorMessage(e)) }
      if (current) timer = window.setTimeout(check, 10000)
    }
    void check()
    return () => { current = false; window.clearTimeout(timer) }
  }, [settings])
  useEffect(() => {
    const onScroll = () => { follow.current = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 220; if (follow.current) setBelow(false) }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    if (follow.current) end.current?.scrollIntoView({ block: 'end' })
    else if (sending) setBelow(true)
  }, [turns, sending])
  useEffect(() => {
    if (!active || sending) return
    let current = true
    const poll = async () => {
      await refreshTurns(conversation)
      if (current) timer = window.setTimeout(poll, 1500)
    }
    let timer = window.setTimeout(poll, 1500)
    return () => { current = false; window.clearTimeout(timer) }
  }, [active?.id, sending, profile, conversation])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 6000)
    return () => clearTimeout(timer)
  }, [notice])
  useLayoutEffect(() => {
    const el = composer.current
    if (!el || expanded) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft, expanded])

  const updateTurn = (turn: Turn) => {
    if (!mounted.current) return
    setTurns(old => ({ ...old, items: old.items.some(t => t.id === turn.id) ? old.items.map(t => t.id === turn.id ? turn : t) : [...old.items, turn] }))
  }
  const send = async (text = draftText) => {
    if (!text || busy.current || active || blocked || loading || reading) return
    if (Array.from(text + reference).length > MAX_COACH_MESSAGE_LENGTH) return
    readGeneration.current++; setOlderBusy(false)
    setExpanded(false)
    busy.current = true; setSending(true); setError(''); follow.current = true
    const ctrl = new AbortController(); controller.current = ctrl
    // Réponses des cases : la saisie en cours n'est pas touchée.
    const fromDraft = text === draftText
    let id = conversation, accepted = false
    try {
      request.current ??= { text, id: newRequestId() }
      if (request.current.text !== text) request.current = { text, id: newRequestId() }
      if (!id) {
        const created = await createConversation(profile)
        id = created.id
        if (!mounted.current) return
        openId.current = id
        setConversation(id); setCurrent(created); remember(`fitness.coach.current.${profile}`, id)
        // URL consultable après rechargement, sans remonter le composant ni couper le flux.
        window.history.replaceState(null, '', href.coachConversation(id))
        void reloadList()
      }
      await sendMessage(profile, id, text + reference, request.current.id, ctrl.signal, turn => {
        updateTurn(turn)
        // Message enregistré par le serveur : la saisie se vide, « Reprendre le message » le restitue au besoin.
        if (!accepted && mounted.current) {
          accepted = true; setSourceId(undefined); setSource(undefined); request.current = null
          if (fromDraft) { changeDraft(''); setDraftKey(conversationDraft(id)) }
        }
      }, workoutTarget)
    } catch (e) {
      if (mounted.current) setError(ctrl.signal.aborted ? 'Réponse interrompue. Votre saisie est conservée.' : errorMessage(e))
    } finally {
      controller.current = null; busy.current = false
      if (mounted.current) {
        await refreshTurns(id)
        if (!mounted.current) return
        setSending(false)
        const list = await reloadList()
        if (mounted.current && list) setCurrent(old => old?.id === id ? list.items.find(c => c.id === id) ?? { ...old, archived_at: null } : old)
      }
    }
  }
  const stop = async () => {
    try {
      if (active) await stopTurn(profile, active.id)
      else controller.current?.abort()
    } catch (e) { setError(errorMessage(e)) }
  }
  const setArchived = async (c: Conversation, archived: boolean, reopen = false) => {
    if (locked) return
    const generation = readGeneration.current
    setError('')
    try {
      const updated = await archiveConversation(profile, c.id, archived)
      if (!mounted.current) return
      if (generation === readGeneration.current) {
        if (archived && conversation === c.id) startNew()
        else if (reopen || conversation === c.id) void open(updated)
      }
      setNotice(archived ? { text: 'Conversation archivée.', undo: updated } : { text: 'Conversation remise dans la liste.' })
      await reloadList()
    } catch (e) { if (mounted.current) setError(errorMessage(e)) }
  }
  const retry = (turn: Turn) => { request.current = null; changeDraft(turn.user_text); composer.current?.focus() }
  const loadOlder = async () => {
    if (olderBusy || turns.next_offset === null) return
    const generation = readGeneration.current
    setOlderBusy(true); setError('')
    try {
      const data = await readTurns(profile, conversation, turns.next_offset)
      if (mounted.current && generation === readGeneration.current) {
        setTurns(old => ({ ...data, items: [...data.items, ...old.items] }))
      }
    } catch (e) {
      if (mounted.current && generation === readGeneration.current) setError(errorMessage(e))
    } finally {
      if (mounted.current && generation === readGeneration.current) setOlderBusy(false)
    }
  }

  const listFailure = historyError && <p role="alert" className="mt-3 text-subhead text-red">Historique indisponible. {historyError} <button type="button" className="min-h-11 text-accent" onClick={() => void reloadList()}>Réessayer</button></p>
  const list = <>
    <div className="grid gap-2.5">
      <SearchField value={query} onChange={setQuery} label="Rechercher dans les conversations" maxLength={100} />
      <Segmented label="Conversations affichées" value={archivedView ? 'archived' : 'active'} onChange={v => setArchivedView(v === 'archived')}
        options={[{ value: 'active', label: 'Récentes' }, { value: 'archived', label: 'Archivées' }]} />
    </div>
    {listFailure}
    {listBusy && <p role="status" className="py-2 text-subhead text-label-2">Chargement des conversations…</p>}
    {conversations.items.length === 0 ? !listBusy && !historyError
      && <p className="py-8 text-center text-subhead text-label-2">{query ? `Aucun résultat pour « ${query} ».` : archivedView ? 'Aucune conversation archivée.' : 'Aucune conversation.'}</p>
      : <Group className="mt-3">
        {conversations.items.map(c => <div key={c.id} className={cx('g-row flex items-stretch pl-4', conversation === c.id && 'bg-fill-4')}>
          <button type="button" disabled={locked} onClick={() => void open(c)} aria-current={conversation === c.id ? 'true' : undefined}
            className="row-sep flex min-h-[60px] min-w-0 flex-1 flex-col justify-center py-2.5 pr-2 text-left disabled:opacity-50">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-subhead font-semibold">{c.title}</span>
              <span className="shrink-0 text-footnote text-label-2 first-letter:uppercase">{when(c.updated_at)}</span>
            </span>
          </button>
          <span className="row-sep flex items-center pr-2">
            <button type="button" disabled={locked} onClick={() => void setArchived(c, !archivedView, archivedView)}
              aria-label={archivedView ? `Désarchiver « ${c.title} »` : `Archiver « ${c.title} »`} title={archivedView ? 'Désarchiver' : 'Archiver'}
              className="grid size-11 place-items-center rounded-full text-label-2 hover:text-accent disabled:text-label-3">
              {archivedView ? <ArchiveRestore size={18} /> : <Archive size={18} />}
            </button>
          </span>
        </div>)}
      </Group>}
    {conversations.next_offset !== null && <Button variant="plain" size="md" className="mt-1 w-full"
      disabled={listBusy} onClick={() => void reloadList(conversations.next_offset!)}>Voir la suite</Button>}
  </>

  return <Page title="Coach" subtitle={current && conversation ? current.title : undefined} actions={<>
    <IconButton label="Conversations" className="min-[1100px]:hidden" disabled={locked} onClick={() => setHistory(true)}><List size={18} strokeWidth={2.4} /></IconButton>
    <IconButton label="Mémoire du coach" onClick={() => { setProposal(undefined); setMemory(true) }}><BookOpen size={17} strokeWidth={2.4} /></IconButton>
    <IconButton label="Nouvelle conversation" disabled={locked || reading} onClick={startNew}><SquarePen size={17} strokeWidth={2.4} /></IconButton>
  </>}>
    <div className="coach-layout">
      <aside className="coach-history" aria-label="Conversations précédentes">{list}</aside>
      <section className="min-w-0" aria-label="Conversation avec le coach">
        {!history && listFailure && <div className="min-[1100px]:hidden">{listFailure}</div>}
        {sourceId && <div className="mb-4 border-l-2 border-accent pl-3 py-1 text-subhead"><span className="block text-footnote text-label-2">Bilan de référence</span>
          {source ? <a href={href.report(source.id)} className="inline-flex min-h-11 items-center font-semibold text-accent">{source.name}</a> : sourceError
            ? <p role="alert">{sourceError} <button className="min-h-11 text-accent" onClick={() => retrySource(n => n + 1)}>Réessayer</button></p> : 'Chargement du bilan…'}</div>}
        {workoutTarget && <p role="status" className="mb-5 rounded-[12px] bg-surface px-4 py-3 text-subhead text-label-2">Ajustement de la version {workoutTarget.version}. <a className="text-accent" href={`${href.workout(workoutTarget.workout_id)}?version=${workoutTarget.version}`}>Voir la séance</a></p>}
        {current?.archived_at && conversation && <div role="status" className="mb-5 flex items-center gap-3 rounded-[12px] bg-surface py-1.5 pr-1.5 pl-4">
          <Archive size={17} className="shrink-0 text-label-2" />
          <p className="flex-1 text-subhead text-label-2">Conversation archivée</p>
          <Button size="sm" variant="gray" disabled={locked} onClick={() => void setArchived(current, false)}>Désarchiver</Button>
        </div>}
        {(loading || reading) ? <div role="status" className="animate-pulse space-y-6 py-4">
          <span className="sr-only">Chargement des échanges…</span>
          <div className="ml-auto h-12 w-2/3 rounded-[20px] bg-surface" /><div className="h-4 w-1/4 rounded bg-fill-4" /><div className="h-24 rounded-[14px] bg-fill-4" />
        </div>
          : readError && current ? <div role="alert" className="space-y-3 py-4">
            <p className="text-subhead text-red">Lecture des échanges impossible. {readError}</p>
            <Button size="md" variant="gray" onClick={() => void open(current)}>Réessayer</Button>
          </div> : turns.items.length === 0 ? <div className="py-3 desk:py-6">
            <h2 className="text-title2">{emptyOffline ? 'Coach hors ligne' : definingGoal ? 'Mon objectif avec le coach' : 'Nouvelle conversation'}</h2>
            {emptyOffline ? <div className="mt-2 max-w-[560px]">
              <p role="status" className="text-subhead text-label-2">{connectionMessage}</p>
              {connection?.local && <Button className="mt-4 w-full" onClick={() => setSettings(true)}>Réglages de ChatGPT</Button>}
              <Group className="mt-7" header="Disponible sans ChatGPT">
                <Row title="Choisir une séance" href={href.library} leading={<Tile><LibraryIcon size={18} /></Tile>} />
                <Row title="Ouvrir mon planning" href={href.planning} leading={<Tile color="var(--color-time)"><CalendarDays size={18} /></Tile>} />
                <Row title="Consulter mes bilans" href={href.recordings} leading={<Tile color="var(--color-distance)"><History size={18} /></Tile>} />
              </Group>
            </div> : definingGoal ? <p className="mt-2 max-w-[480px] text-subhead text-label-2">Décris ce que tu aimerais accomplir, ou envoie le message ci-dessous pour en discuter.</p>
            : !sourceId && !blocked && <Group className="mt-5 w-full max-w-[560px]">
              {SUGGESTIONS.map(({ label, draft, Icon }) => <Row key={label} title={label} leading={<Tile><Icon size={18} /></Tile>} onClick={() => { changeDraft(draft); composer.current?.focus() }} />)}
            </Group>}
          </div> : <>
            {turns.next_offset !== null && <div className="mb-4 text-center"><Button variant="plain" size="md"
              disabled={olderBusy || locked} onClick={() => void loadOlder()}>{olderBusy ? 'Chargement…' : 'Échanges plus anciens'}</Button></div>}
            {turns.items.map(turn => <article key={turn.id} className="mb-9">
              <div className="flex flex-col items-end">
                <UserMessage text={turn.user_text} />
                <time dateTime={turn.created_at} className="mt-1 mr-1 text-caption2 text-label-2">{date(turn.created_at)}</time>
              </div>
              <div className="mt-4">
                <p className="mb-2 flex items-center gap-2 text-footnote font-semibold text-label-2">
                  <Glyph size={24}><CoachIcon size={14} /></Glyph>Coach
                  {turn.status === 'running' && <span role="status" className="flex items-center gap-1 font-normal"><span className="size-1.5 animate-pulse-dot rounded-full bg-accent" />Réponse en cours</span>}
                </p>
                {turn.answer ? <div className="coach-prose text-body leading-relaxed"><Markdown skipHtml components={{ img: () => null, a: ({ href: to, children }) => {
                  const allowed = to === href.prepareProgramme || turn.sources.some(source => source.href === to)
                  return allowed ? <a href={to}>{children}</a> : <span>{children}</span>
                } }}>{turn.answer}</Markdown></div> : turn.status === 'running' ? <p className="text-subhead text-label-2">Le coach consulte vos données…</p> : null}
              </div>
              {turn.sources.length > 0 && <div className="mt-3 flex flex-wrap gap-2" aria-label="Séances consultées">{turn.sources.map(s => <a key={`${s.id}:${s.version}`} href={s.href}
                className="pressable inline-flex min-h-11 max-w-full flex-wrap items-center gap-1.5 rounded-[12px] bg-fill-3 py-1.5 pr-3 pl-2.5 text-footnote font-medium wrap-anywhere text-accent">
                <LibraryIcon size={15} />{s.name}<span className="text-label-2">{s.href.startsWith('#/planning?') ? 'Planning'
                  : s.href.startsWith('#/bilans/') ? 'Bilan' : `v${s.version}`}</span></a>)}</div>}
              {turn.status !== 'running' && turn.status !== 'completed' && <div role="status" className="mt-4 rounded-[12px] bg-orange/15 px-4 py-3 text-subhead text-orange">
                <p className="font-semibold">{turn.status === 'interrupted' ? 'Réponse interrompue' : 'Réponse échouée'} · incomplète</p>
                <p className="mt-0.5">{turn.error_message ?? 'Le texte reçu a été conservé.'}</p>
                <div className="mt-1 flex flex-wrap gap-x-4">
                  <button disabled={locked} onClick={() => retry(turn)} className="min-h-11 font-semibold disabled:opacity-50">Reprendre le message</button>
                  {turn.error === 'limit' && <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">Consulter l’usage ChatGPT</a>}
                </div>
              </div>}
              {turn.status === 'completed' && turn.error === 'tool_error' && <p className="mt-3 text-footnote text-orange" role="status">Une consultation a échoué : les données correspondantes n’ont pas pu être vérifiées.</p>}
              {turn.status === 'completed' && turn.error === 'memory_error' && <p className="mt-3 text-footnote text-orange" role="status">{turn.error_message}</p>}
              {turn.status === 'completed' && (turn.error === 'workout_invalid' || turn.error === 'goal_invalid') && <p className="mt-3 text-subhead text-red" role="alert">{turn.error_message ?? 'Le coach doit reformuler sa proposition.'}</p>}
              {!!turn.questions?.length && <CoachQuestions key={`${turn.id}:${turn.status}`} questions={turn.questions} disabled={locked || blocked}
                onSubmit={turn.status === 'completed' && turn.id === turns.items.at(-1)?.id ? text => void send(text) : undefined} />}
              {turn.goal_proposal && <CoachGoalProposal profile={profile} turn={turn.id} proposal={turn.goal_proposal} disabled={locked || reading}
                changed={proposal => setTurns(old => ({ ...old, items: old.items.map(item => item.id === turn.id ? { ...item, goal_proposal: proposal } : item) }))}
                discuss={() => { if (!draft.trim()) changeDraft('J’aimerais ajuster cet objectif : '); composer.current?.focus() }} />}
              {turn.workout_proposals.map(value => <WorkoutProposalCard key={value.id} profile={profile} value={value} changed={() => {
                void refreshTurns(turn.conversation_id)
              }} />)}
              {turn.proposals.map((value, index) => <div key={index} className="mt-4 rounded-[14px] bg-surface p-4">
                <p className="flex items-center gap-1.5 text-footnote font-semibold text-label-2"><BookOpen size={14} />{value.saved_memory_id ? 'Préférence enregistrée' : 'Préférence proposée'}</p>
                <p className="mt-1.5 text-body">{value.content}</p>
                <Button className="mt-3" size="sm" variant="gray" onClick={() => { setProposal(value.saved_memory_id ? undefined : { value, turn: turn.id, index }); setMemory(true) }}>{value.saved_memory_id ? 'Voir la mémoire' : 'Vérifier et mémoriser'}</Button>
              </div>)}
              {turn.status !== 'running' && <details className="group mt-2 text-caption text-label-2">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                  Usage<ChevronRight size={13} className="transition-transform duration-300 ease-ios group-open:rotate-90" />
                </summary>
                <div className="rounded-[10px] bg-surface px-3 py-2.5 leading-relaxed">
                  {turn.model && <p>Modèle : {turn.model}</p>}
                  <p>{turn.usage.requests} requête{turn.usage.requests > 1 ? 's' : ''} au modèle. {turn.usage.reports.length !== turn.usage.requests ? 'Mesure partielle : OpenAI n’a pas transmis tous les compteurs.' : ''}</p>
                  {turn.usage.reports.length > 0 && <p>Tokens signalés : {(['input_tokens', 'cached_input_tokens', 'output_tokens'] as const).map((key, i) => {
                    const values = turn.usage.reports.map(r => r[key]); const total = values.some(v => v === null) ? 'indisponible' : values.reduce<number>((sum, v) => sum + (v ?? 0), 0).toLocaleString('fr-FR')
                    return `${['entrée', 'dont cache', 'sortie'][i]} ${total}`
                  }).join(' · ')}</p>}
                  <p>Ces compteurs ne donnent pas le quota restant du forfait.</p>
                </div>
              </details>}
            </article>)}
          </>}
        <div ref={end} className="h-3 scroll-mb-64" />
        <div className="coach-composer">
          {below && <button onClick={() => { follow.current = true; setBelow(false); end.current?.scrollIntoView({ block: 'end', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }) }}
            className="pressable mx-auto mb-2 flex min-h-11 items-center gap-2 rounded-full bg-surface-2 px-4 text-subhead shadow-[0_4px_16px_rgba(0,0,0,.5)]"><ArrowDown size={16} />Dernière réponse</button>}
          {notice && <div role="status" className="animate-fade mx-auto mb-2 flex w-fit max-w-full items-center gap-3 rounded-full bg-surface-2 py-1 pr-1 pl-4 text-subhead shadow-[0_4px_16px_rgba(0,0,0,.5)]">
            {notice.text}
            {notice.undo && <Button size="sm" variant="plain" onClick={() => { const undo = notice.undo!; setNotice(undefined); void setArchived(undo, false, true) }}>Annuler</Button>}
          </div>}
          {(error || connectionError) && <p role="alert" className="mb-2 rounded-[12px] bg-red/15 px-4 py-2.5 text-subhead text-red">{error || connectionError}</p>}
          {connectionMessage && !emptyOffline && !connectionError && <p role="status" className="mb-2 flex items-center justify-between gap-3 rounded-[12px] bg-surface px-4 py-2 text-subhead text-label-2">
            {connectionMessage}{connection?.local && <button type="button" onClick={() => setSettings(true)} className="flex min-h-11 shrink-0 items-center text-accent">Réglages</button>}</p>}
          <form onSubmit={e => { e.preventDefault(); if (!sendDisabled) void send() }} className="flex items-end gap-1 rounded-[22px] bg-surface py-1 pr-1 pl-4 shadow-[inset_0_0_0_0.5px_var(--color-sep)] focus-within:shadow-[inset_0_0_0_1px_var(--color-label-3)]">
            <textarea ref={composer} aria-label="Message au coach" aria-describedby="coach-draft-count" aria-invalid={draftTooLong} placeholder={unavailable ? 'Préparer un brouillon' : 'Écrire ou coller un message'} rows={1} readOnly={locked || loading || reading}
              value={draft} onChange={e => changeDraft(e.target.value)} onKeyDown={e => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                if (e.ctrlKey || e.metaKey || finePointer()) { e.preventDefault(); if (!sendDisabled) void send() }
              }} className="max-h-[min(184px,25dvh)] min-h-9 min-w-0 flex-1 resize-none self-center overscroll-contain bg-transparent py-1.5 text-body outline-none placeholder:text-label-2 focus-visible:outline-none" />
            <button type="button" aria-label="Agrandir la saisie" title="Agrandir la saisie" aria-haspopup="dialog" disabled={locked}
              className="pressable grid size-11 shrink-0 place-items-center rounded-full text-label-2 hover:bg-fill-4 disabled:text-label-3"
              onClick={() => setExpanded(true)}><Maximize2 size={18} /></button>
            {locked ? <button type="button" aria-label="Interrompre la réponse" onClick={() => void stop()} className="pressable grid size-11 shrink-0 place-items-center rounded-full bg-label text-bg"><Square size={14} fill="currentColor" /></button>
              : <button type="submit" aria-label="Envoyer le message" disabled={sendDisabled}
                className="pressable grid size-11 shrink-0 place-items-center rounded-full bg-accent text-on-accent disabled:bg-fill-3 disabled:text-label-3"><ArrowUp size={20} strokeWidth={2.6} /></button>}
          </form>
          <p id="coach-draft-count" className={cx('px-3 text-right text-caption2', draftTooLong ? 'text-red' : 'text-label-2', draftLength < MAX_COACH_MESSAGE_LENGTH * .9 && 'sr-only')}>{draftWarning || draftCount}</p>
        </div>
      </section>
    </div>
    <Sheet open={expanded} onClose={() => setExpanded(false)} title="Message au coach" wide footer={
      <div className="flex justify-end gap-2">
        <Button size="md" variant="gray" onClick={() => setExpanded(false)}>Terminé</Button>
        <Button size="md" disabled={sendDisabled} onClick={() => void send()}>Envoyer</Button>
      </div>
    }>
      <textarea aria-label="Texte du message" aria-describedby="coach-expanded-count" aria-invalid={draftTooLong} readOnly={locked}
        placeholder="Ajoutez votre contexte ou collez une conversation ChatGPT" value={draft} onChange={e => changeDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.nativeEvent.isComposing) return
          e.preventDefault()
          if (!sendDisabled) void send()
        }} className="block h-[min(52dvh,460px)] w-full resize-none overscroll-contain rounded-[12px] bg-surface-2 px-4 py-3 text-body placeholder:text-label-2" />
      <p id="coach-expanded-count" className={cx('mt-2 px-1 text-footnote', draftTooLong ? 'text-red' : 'text-label-2')}>{draftWarning || draftCount}</p>
    </Sheet>
    {settings && <Sheet open onClose={() => setSettings(false)} title="Réglages du coach">
      <ChatGPTSettings readOnly={server.status !== 'ok'} />
    </Sheet>}
    <Sheet open={history} onClose={() => setHistory(false)} title="Conversations" trailing={<button className="h-11 min-w-11 text-headline text-accent" onClick={() => setHistory(false)}>OK</button>}>
      {list}
    </Sheet>
    {memory && <CoachMemory profile={profile} close={() => setMemory(false)} proposal={proposal} saved={() => {
      setNotice({ text: 'Mémoire mise à jour.' })
      if (conversation && !sending) void refreshTurns(conversation)
    }} />}
  </Page>
}
