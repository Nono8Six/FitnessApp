import { Check, Target } from 'lucide-react'
import { useState } from 'react'
import { ApiError, errorMessage } from '../lib/api'
import { confirmGoalProposal, type GoalProposal } from '../lib/coach'
import { metrics } from '../lib/goals'
import { href } from '../lib/router'
import { Button } from './ui'

const dates = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' })
const number = new Intl.NumberFormat('fr-FR', { maximumSignificantDigits: 6 })

export function CoachGoalProposal({ profile, turn, proposal, disabled, changed, discuss }: {
  profile: string; turn: string; proposal: GoalProposal; disabled: boolean
  changed: (proposal: GoalProposal) => void; discuss: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const { goal, status } = proposal
  const rule = goal.tracking
  const confirm = async () => {
    setSaving(true); setError('')
    try { changed(await confirmGoalProposal(profile, turn)) }
    catch (e) { setError(errorMessage(e)); setConflict(e instanceof ApiError && e.status === 409) }
    finally { setSaving(false) }
  }
  return <section aria-label="Proposition d’objectif" className="mt-4 max-w-[560px] rounded-[16px] bg-surface p-4">
    <p role="status" className="flex items-center gap-2 text-footnote font-semibold text-label-2">
      {status === 'accepted' ? <Check size={16} className="text-accent" /> : <Target size={16} />}
      {status === 'accepted' ? 'Objectif validé dans cet échange' : status === 'superseded' ? 'Proposition remplacée' : 'Objectif proposé'}
    </p>
    <h3 className="mt-2 text-title3 wrap-anywhere">{goal.description}</h3>
    {goal.target_date && <p className="mt-1 text-subhead text-label-2">Échéance le <time dateTime={goal.target_date}>{dates.format(new Date(goal.target_date))}</time></p>}
    <p className="mt-3 text-body wrap-anywhere">{goal.milestone}</p>
    <dl className="mt-3 border-t border-sep pt-3 text-subhead">
      <dt className="font-semibold">{rule.period === 'week' ? 'Suivi par semaine' : 'Suivi par mois'}</dt>
      <dd>{metrics[rule.metric]}{rule.target !== null && <> · {number.format(rule.target)}</>}
        {rule.min_speed_kmh !== null && <> à partir de {number.format(rule.min_speed_kmh)} km/h</>}</dd>
      <dd className="mt-1 text-footnote text-label-2">Séances écourtées {rule.include_shortened ? 'incluses' : 'exclues'} · Hors programme {rule.include_unplanned ? 'incluses' : 'exclues'}</dd>
    </dl>
    {error && <p role="alert" className="mt-3 text-subhead text-red">{error}</p>}
    {status === 'pending' && <div className="mt-3 flex flex-wrap gap-2">
      <Button size="md" disabled={saving || disabled || conflict} onClick={() => void confirm()}>{saving ? 'Validation…' : 'Valider cet objectif'}</Button>
      <Button size="md" variant="plain" disabled={saving || disabled} onClick={discuss}>En discuter</Button>
    </div>}
    {status === 'accepted' && <a className="mt-2 inline-flex min-h-11 items-center text-subhead font-semibold text-accent" href={href.prepareProgramme}>Préparer mon programme</a>}
  </section>
}
