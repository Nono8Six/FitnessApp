import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CoachIcon } from '../components/Icons'
import { Button, Sheet } from '../components/ui'
import { ApiError, errorMessage } from '../lib/api'
import { metrics, saveGoal, suggestGoal, type GoalAdvice, type Metric, type Tracking, type TrainingGoal } from '../lib/goals'

const fieldClass = 'block min-h-12 w-full min-w-0 rounded-[12px] bg-surface-2 px-3.5 py-3 text-[16px] leading-snug text-label placeholder:text-label-2 disabled:text-label-2'
const labelClass = 'mb-2 block text-subhead font-semibold text-label'

export function GoalEditor({ profile, goal, close, saved, reload }: {
  profile: string
  goal: TrainingGoal | null
  close: () => void
  saved: (goal: TrainingGoal) => void
  reload: () => void
}) {
  const id = useId()
  const [description, setDescription] = useState(goal?.description ?? '')
  const [milestone, setMilestone] = useState(goal?.milestone ?? '')
  const [date, setDate] = useState(goal?.target_date ?? '')
  const previous = goal?.tracking
  const [metric, setMetric] = useState<Metric | ''>(previous?.metric ?? '')
  const [period, setPeriod] = useState<Tracking['period']>(previous?.period ?? 'week')
  const [target, setTarget] = useState(previous?.target?.toString() ?? '')
  const [speed, setSpeed] = useState(previous?.min_speed_kmh?.toString() ?? '')
  const [shortened, setShortened] = useState(previous?.include_shortened ?? true)
  const [unplanned, setUnplanned] = useState(previous?.include_unplanned ?? true)
  const [advice, setAdvice] = useState<GoalAdvice>()
  const [clarification, setClarification] = useState('')
  const [pending, setPending] = useState<'advice' | 'save'>()
  const [error, setError] = useState('')
  const [adviceError, setAdviceError] = useState('')
  const [conflict, setConflict] = useState(false)
  const milestoneField = useRef<HTMLTextAreaElement>(null)
  const clarificationField = useRef<HTMLInputElement>(null)
  const draft = { description: description.trim(), target_date: date || null }
  const tracking: Tracking | null = metric ? { metric, period,
    target: metric === 'observations' || !target ? null : Number(target),
    min_speed_kmh: metric === 'continuous_minutes' && speed ? Number(speed) : null,
    include_shortened: shortened, include_unplanned: unplanned } : null
  const dirty = !goal || draft.description !== goal.description || milestone.trim() !== goal.milestone
    || draft.target_date !== goal.target_date
    || JSON.stringify(tracking) !== JSON.stringify(previous ?? null)

  useEffect(() => {
    if (advice) (advice.question ? clarificationField : milestoneField).current?.focus()
  }, [advice])

  const resetAdvice = () => {
    setAdvice(undefined)
    setClarification('')
    setAdviceError('')
  }
  const askCoach = async () => {
    if (pending || !draft.description) return
    setPending('advice')
    setAdviceError('')
    try {
      const answer = clarification.trim()
      const result = await suggestGoal(profile, {
        ...draft,
        ...(advice?.question && answer ? { clarification: `${advice.question}\n${answer}` } : {}),
      })
      setAdvice(result)
      setMilestone(result.milestone)
      setClarification('')
    } catch (err) {
      setAdviceError(errorMessage(err))
    } finally { setPending(undefined) }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const repere = milestone.trim()
    if (pending || conflict || !dirty || !draft.description || !repere) return
    setPending('save')
    setError('')
    try {
      saved(await saveGoal(profile, { ...draft, milestone: repere, tracking, revision: goal?.revision ?? 0 }))
    } catch (err) {
      setConflict(err instanceof ApiError && err.status === 409)
      setError(errorMessage(err))
    } finally { setPending(undefined) }
  }

  return <Sheet open title={goal ? 'Modifier mon objectif' : 'Définir mon objectif'}
    onClose={() => { if (pending !== 'save') close() }} footer={
      <Button form={id} type="submit" className="w-full"
        disabled={!!pending || conflict || !dirty || !draft.description || !milestone.trim()}>
        {pending === 'save' ? 'Enregistrement…' : 'Enregistrer l’objectif'}
      </Button>
    }>
    <form id={id} onSubmit={submit}>
      <fieldset disabled={!!pending} className="grid min-w-0 gap-5">
        <div>
          <label htmlFor={`${id}-description`} className={labelClass}>Qu’aimerais-tu accomplir ?</label>
          <textarea id={`${id}-description`} name="description" rows={2} maxLength={240} required
            className={`${fieldClass} resize-y`} placeholder="Par exemple, retrouver un rythme régulier."
            value={description} onChange={event => { setDescription(event.target.value); resetAdvice() }} />
        </div>
        <div>
          <label htmlFor={`${id}-date`} className={labelClass}>
            Échéance <span className="ml-1 font-normal text-label-2">(facultative)</span>
          </label>
          <input id={`${id}-date`} name="target_date" type="date" max="9999-12-31"
            className={`${fieldClass} max-w-full appearance-none`}
            defaultValue={goal?.target_date ?? ''} onInput={event => { setDate(event.currentTarget.value); resetAdvice() }} />
        </div>
        <div className="border-t border-sep pt-4">
          <label htmlFor={`${id}-milestone`} className={labelClass}>Repère de progression</label>
          <textarea ref={milestoneField} id={`${id}-milestone`} name="milestone" rows={2} maxLength={160} required
            className={`${fieldClass} resize-y`} placeholder="Par exemple, deux séances par semaine."
            value={milestone} onChange={event => setMilestone(event.target.value)} />
          {advice && <p role="status" className="mt-2 text-footnote text-label-2">
            {milestone === advice.milestone ? 'Repère proposé par le coach. Tu peux le modifier.' : 'Repère modifié.'}
          </p>}
          {advice?.question && <div className="mt-4 rounded-[12px] bg-surface-2 p-3.5">
            <label htmlFor={`${id}-clarification`} className={`${labelClass} wrap-anywhere`}>{advice.question}</label>
            <input ref={clarificationField} id={`${id}-clarification`} maxLength={180} value={clarification}
              className={`${fieldClass} bg-fill-3`} placeholder="Ta précision"
              onChange={event => setClarification(event.target.value)} />
          </div>}
          <Button type="button" size="md" variant="gray" className="mt-3 max-w-full"
            disabled={!draft.description || !!advice?.question && !clarification.trim()} onClick={() => void askCoach()}>
            <CoachIcon size={17} aria-hidden />
            {pending === 'advice' ? 'Le coach prépare le repère…' : advice?.question ? 'Affiner le repère' : 'Demander au coach'}
          </Button>
          {pending === 'advice' && <span role="status" className="sr-only">Le coach prépare le repère.</span>}
          {adviceError && <p role="alert" className="mt-3 text-footnote text-red">{adviceError}</p>}
        </div>
        <div className="grid gap-3 border-t border-sep pt-4">
          <label><span className={labelClass}>Comment suivre ce repère ?</span>
            <select className={fieldClass} value={metric} onChange={e => { setMetric(e.target.value as Metric | ''); setTarget('') }}>
              <option value="">Choisir plus tard</option>
              {Object.entries(metrics).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {metric && <>
            <div className="grid gap-3 min-[380px]:grid-cols-2">
              {metric !== 'observations' && <label><span className={labelClass}>
                {metric === 'sessions' ? 'Séances visées' : metric.endsWith('_km') ? 'Cible (km)' : 'Cible (min)'}
              </span>
                <input type="number" min={metric === 'sessions' ? 1 : 0.001} step={metric === 'sessions' ? 1 : 'any'}
                  required className={fieldClass} value={target} onChange={e => setTarget(e.target.value)} />
              </label>}
              <label><span className={labelClass}>Période</span>
                <select className={fieldClass} value={period} onChange={e => setPeriod(e.target.value as Tracking['period'])}>
                  <option value="week">Semaine</option><option value="month">Mois</option>
                </select>
              </label>
            </div>
            {metric === 'continuous_minutes' && <label><span className={labelClass}>Vitesse minimale du tapis (km/h)</span>
              <input type="number" min="0.1" max="16" step="any" required className={fieldClass} value={speed}
                onChange={e => setSpeed(e.target.value)} />
              <span className="mt-2 block text-footnote text-label-2">Le calcul retient le plus long passage mesuré à cette vitesse ou au-dessus. Une pause ou un manque de mesures coupe le passage.</span>
            </label>}
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-accent" checked={shortened}
              onChange={e => setShortened(e.target.checked)} />Inclure les séances écourtées</label>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-accent" checked={unplanned}
              onChange={e => setUnplanned(e.target.checked)} />Inclure les séances hors programme</label>
          </>}
        </div>
      </fieldset>
      {error && <p role="alert" className="mt-3 text-footnote text-red">{error}</p>}
      {conflict && <Button type="button" size="md" variant="plain" onClick={reload}>Recharger l’objectif</Button>}
    </form>
  </Sheet>
}
