import { ArrowDownUp, ArrowRight, BookOpen, BookmarkCheck, Check, ChevronDown, ChevronRight, FileUp, FolderOpen, Pencil, Plus, Search, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { ProgrammeMini } from '../components/charts'
import { LibraryIcon } from '../components/Icons'
import { Menu } from '../components/Menu'
import { Page } from '../components/Shell'
import { Chip, Glyph, SearchField } from '../components/ui'
import { useWorkoutActions, WorkoutMenu } from '../components/WorkoutActions'
import { WorkoutMetrics } from '../components/WorkoutCard'
import { WeightLink, WorkoutError, WorkoutLoading } from '../components/WorkoutSummary'
import { href, navigate } from '../lib/router'
import { GOAL_SHORT, LEVELS, useLibrary, type Goal, type Level, type Workout, type WorkoutInput } from '../lib/workouts'
import { Discover } from './Discover'
import { FouleeImport } from './FouleeImport'

const sortLabels = { recent: 'Modification récente', name: 'Nom de A à Z', duration: 'Durée croissante' }
const dateLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
type Sort = keyof typeof sortLabels
const forSearch = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr').trim()
const origin = (w: Workout) => w.origin?.kind === 'catalog' ? 'Catalogue' : w.origin?.kind === 'chatgpt' ? 'Coach' : 'Création manuelle'
const filtersByProfile = new Map<string, { query: string; goal: Goal | ''; level: Level | ''; sort: Sort }>()
const defaults = { query: '', goal: '', level: '', sort: 'recent' } as const

function SavedLibrary({ profile }: { profile: string }) {
  const [filters, setFilters] = useState(() => filtersByProfile.get(profile) ?? defaults)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const change = (patch: Partial<typeof filters>) => {
    const next = { ...filters, ...patch }
    filtersByProfile.set(profile, next)
    setFilters(next)
  }
  const { state, reload } = useLibrary(profile)
  const actions = useWorkoutActions(profile, reload, reload)
  if (state.status === 'loading') return <WorkoutLoading cards={2} />
  if (state.status === 'error') return <WorkoutError message={state.message} retry={reload} />
  const { workouts, selected_id: selectedId } = state.data
  if (!workouts.length) return <section className="library-empty">
    <Glyph size={48}><LibraryIcon size={25} /></Glyph>
    <h2 className="mt-4 text-title2">Votre première séance</h2>
    <p className="mt-2 text-subhead text-label-2">Choisissez un modèle à adapter ou composez vos propres blocs sur tapis.</p>
    <div className="mt-5 flex flex-wrap gap-2">
      <a className="today-choose" href={href.catalog}>Parcourir le catalogue <ArrowRight size={17} /></a>
      <a className="today-detail-link" href={href.newWorkout}>Créer une séance</a>
    </div>
  </section>

  const { query, goal, level, sort } = filters
  const needle = forSearch(query)
  const filtered = !!(needle || goal || level)
  const featured = !filtered && sort === 'recent' ? workouts.find(w => w.id === selectedId) : undefined
  const rows = workouts.filter(w => w !== featured && (!goal || w.goal === goal) && (!level || w.level === level)
    && (!needle || forSearch(w.name).includes(needle)))
  if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
  if (sort === 'duration') rows.sort((a, b) => a.summary.sec - b.summary.sec)
  const reset = () => change({ query: '', goal: '', level: '' })
  const filterCount = Number(!!goal) + Number(!!level)
  const plural = rows.length > 1 ? 's' : ''
  const resultLabel = filtered ? `résultat${plural}`
    : featured ? `autre${plural} séance${plural}` : `séance${plural} enregistrée${plural}`
  return <>
    <div className="library-toolbar">
      <SearchField value={query} onChange={query => change({ query })} label="Rechercher une séance" placeholder="Nom de séance" maxLength={80} />
      <button type="button" aria-label={filterCount ? `Filtres (${filterCount})` : 'Filtres'} aria-expanded={filtersOpen} aria-controls="library-filters"
        onClick={() => setFiltersOpen(!filtersOpen)} className={`library-tool ${filterCount ? 'text-accent' : ''}`}>
        <SlidersHorizontal size={17} /><span className="hidden min-[360px]:inline">Filtres</span>{filterCount > 0 && filterCount}
      </button>
      <Menu label={`Trier les séances : ${sortLabels[sort]}`} className="library-tool"
        button={<><ArrowDownUp size={17} /><span className="library-tool-label">{sortLabels[sort]}</span><ChevronDown className="library-tool-label" size={14} /></>}
        items={(Object.keys(sortLabels) as Sort[]).map(key => ({ label: sortLabels[key], checked: key === sort, onSelect: () => change({ sort: key }) }))} />
    </div>
    <div id="library-filters" hidden={!filtersOpen} className="library-filters">
      <fieldset><legend>Objectif</legend>
        <Chip selected={!goal} onClick={() => change({ goal: '' })}>Tous</Chip>
        {(Object.keys(GOAL_SHORT) as Goal[]).map(key => <Chip key={key} selected={goal === key} onClick={() => change({ goal: key })}>{GOAL_SHORT[key]}</Chip>)}
      </fieldset>
      <fieldset><legend>Niveau</legend>
        <Chip selected={!level} onClick={() => change({ level: '' })}>Tous</Chip>
        {(Object.keys(LEVELS) as Level[]).map(key => <Chip key={key} selected={level === key} onClick={() => change({ level: key })}>{LEVELS[key]}</Chip>)}
      </fieldset>
    </div>
    {actions.feedback}
    {workouts[0].summary.energy.weight_kg === null && <WeightLink className="mb-4" />}
    {featured && <section className="library-feature" aria-labelledby="selected-workout">
      <div className="library-feature-cover">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-footnote font-semibold"><BookmarkCheck size={18} className="text-accent" />Séance libre choisie</span>
          <WorkoutMenu workout={featured} selected actions={actions} inLibrary />
        </div>
        <h2 id="selected-workout"><a href={href.workout(featured.id)}>{featured.name}</a></h2>
        <p className="text-subhead text-white/85">{[featured.goal && GOAL_SHORT[featured.goal], featured.level && LEVELS[featured.level], origin(featured)].filter(Boolean).join(' · ')}</p>
        <a href={href.workout(featured.id)} className="library-open">Ouvrir la séance <ArrowRight size={16} /></a>
      </div>
      <div className="library-feature-program">
        <div className="flex items-baseline justify-between gap-3"><h3 className="text-headline">Programme</h3>
          <span className="text-footnote text-label-2">{featured.blocks.length} segment{featured.blocks.length > 1 ? 's' : ''}</span></div>
        <ProgrammeMini blocks={featured.blocks} height={54} />
        <WorkoutMetrics summary={featured.summary} />
      </div>
    </section>}
    {(rows.length > 0 || filtered) && <section aria-labelledby="library-results">
      <div className="library-results-heading">
        <h2 id="library-results" className="text-title2" aria-live="polite">{rows.length} {resultLabel}</h2>
        {filtered && <button className="min-h-11 text-subhead text-accent" onClick={reset}>Tout effacer</button>}
      </div>
      {(goal || level || sort !== 'recent') && <p className="mb-3 text-footnote text-label-2">
        {[goal && GOAL_SHORT[goal], level && LEVELS[level], sort !== 'recent' && sortLabels[sort]].filter(Boolean).join(' · ')}
      </p>}
      {rows.length ? <ul className="saved-workouts">{rows.map(w => <li key={w.id} className="saved-workout">
        <a href={href.workout(w.id)} className="saved-workout-link">
          <div className="saved-workout-name">
            {selectedId === w.id && <p className="mb-1 flex items-center gap-1 text-footnote font-semibold text-accent"><Check size={14} />Séance libre choisie</p>}
            <h3 className="text-headline">{w.name}</h3>
            <p className="mt-1 text-footnote text-label-2">{[w.goal && GOAL_SHORT[w.goal], w.level && LEVELS[w.level], origin(w)].filter(Boolean).join(' · ')}</p>
            <p className="mt-1 text-footnote text-label-2">Version {w.version} du <time dateTime={w.created_at}>{dateLabel.format(new Date(w.created_at))}</time></p>
          </div>
          <ProgrammeMini blocks={w.blocks} height={34} className="saved-workout-chart" />
          <WorkoutMetrics summary={w.summary} />
          <ChevronRight className="saved-workout-chevron" size={17} />
        </a>
        <WorkoutMenu workout={w} selected={w.id === selectedId} actions={actions} inLibrary />
      </li>)}</ul> : <div className="library-no-results"><Search size={22} />
        <h3 className="text-headline">Aucune séance trouvée</h3>
        <p className="text-subhead text-label-2">Essayez un autre nom ou effacez les filtres.</p></div>}
    </section>}
  </>
}

export function Library({ profile, initialView = 'mine', onImport }: {
  profile: string; initialView?: 'discover' | 'mine'; onImport: (draft: WorkoutInput) => void
}) {
  const [importOpen, setImportOpen] = useState(false)
  const create = <Menu label="Créer une séance" className="pressable inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-accent px-3 text-subhead font-semibold text-on-accent desk:px-4"
    button={<><Plus size={18} strokeWidth={2.6} /><span className="max-[359px]:hidden">Créer<span className="hidden desk:inline"> une séance</span></span></>}
    items={[
      { label: 'Composer une séance', icon: <Pencil size={17} />, onSelect: () => navigate(href.newWorkout) },
      { label: 'Partir d’un modèle', icon: <BookOpen size={17} />, onSelect: () => navigate(href.catalog) },
      { label: 'Créer avec le coach', icon: <Sparkles size={18} />, onSelect: () => navigate(href.coachCreate) },
      'separator',
      { label: 'Importer depuis Foulée', icon: <FileUp size={18} />, onSelect: () => setImportOpen(true) },
    ]} />
  return <Page title="Séances" actions={create}>
    <nav className="library-nav" aria-label="Bibliothèque de séances">
      <a href={href.myWorkouts} aria-current={initialView === 'mine' ? 'page' : undefined}><FolderOpen size={18} />Mes séances</a>
      <a href={href.catalog} aria-current={initialView === 'discover' ? 'page' : undefined}><BookOpen size={18} />Catalogue</a>
    </nav>
    {initialView === 'discover' ? <Discover profile={profile} /> : <SavedLibrary profile={profile} />}
    {importOpen && <FouleeImport onClose={() => setImportOpen(false)} onImport={onImport} />}
  </Page>
}
