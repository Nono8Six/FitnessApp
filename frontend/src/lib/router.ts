import { useEffect, useState } from 'react'

/** Les routes apparaissent avec la brique qui construit leur écran. */
export type Route = { name: 'today' } | { name: 'settings'; treadmill?: boolean } | { name: 'direct' } | { name: 'test' }
  | { name: 'coach'; reportId?: string; conversationId?: string; target?: { workout_id: string; version: number }; createWorkout?: boolean; goalAction?: 'define' | 'progress' }
  | { name: 'library'; view?: 'discover' | 'mine' } | { name: 'editor'; id?: string; proposalId?: string; fromFoulee?: boolean }
  | { name: 'workout'; id: string; version?: number }
  | { name: 'recordings'; workoutId?: string } | { name: 'report'; id: string }
  | { name: 'planning'; activity?: string; week?: string; day?: string; report?: string; prepare?: boolean; view?: 'month'; month?: string }
  | { name: 'fouleeTransfer'; query: string }

export function parse(hash: string): Route {
  if (hash === href.courseTest) return { name: 'test' }
  if (hash === href.recordings) return { name: 'recordings' }
  const reports = /^#\/bilans\?seance=([a-f0-9]{32})$/.exec(hash)
  if (reports) return { name: 'recordings', workoutId: reports[1] }
  const report = /^#\/bilans\/([a-f0-9]{32})$/.exec(hash)
  if (report) return { name: 'report', id: report[1] }
  if (hash === href.planning) return { name: 'planning' }
  if (hash === href.prepareProgramme) return { name: 'planning', prepare: true }
  const outdoor = /^#\/planning\?semaine=(\d{4}-\d{2}-\d{2})&jour=(\d{4}-\d{2}-\d{2})&sortie=([a-f0-9]{32})$/.exec(hash)
  if (outdoor) return { name: 'planning', week: outdoor[1], day: outdoor[2], activity: outdoor[3] }
  const week = /^#\/planning\?semaine=(\d{4}-\d{2}-\d{2})(?:&jour=(\d{4}-\d{2}-\d{2}))?$/.exec(hash)
  if (week) return { name: 'planning', week: week[1], day: week[2] }
  if (hash === href.planningMonth()) return { name: 'planning', view: 'month' }
  const month = /^#\/planning\?mois=(\d{4}-\d{2})(?:&jour=(\d{4}-\d{2}-\d{2}))?$/.exec(hash)
  if (month) return { name: 'planning', view: 'month', month: month[1], day: month[2] }
  const follow = /^#\/planning\?bilan=([a-f0-9]{32})$/.exec(hash)
  if (follow) return { name: 'planning', report: follow[1] }
  if (hash === href.settings) return { name: 'settings' }
  if (hash === href.treadmill) return { name: 'settings', treadmill: true }
  if (hash === href.direct) return { name: 'direct' }
  if (hash === href.library) return { name: 'library' }
  if (hash === href.myWorkouts) return { name: 'library', view: 'mine' }
  if (hash === href.catalog) return { name: 'library', view: 'discover' }
  if (hash === href.coach) return { name: 'coach' }
  if (hash === href.coachCreate) return { name: 'coach', createWorkout: true }
  if (hash === href.coachProgress) return { name: 'coach', goalAction: 'progress' }
  if (hash === href.coachGoal) return { name: 'coach', goalAction: 'define' }
  const source = /^#\/coach\?bilan=([a-f0-9]{32})$/.exec(hash)
  if (source) return { name: 'coach', reportId: source[1] }
  const coach = /^#\/coach\?conversation=([a-f0-9]{32})$/.exec(hash)
  if (coach) return { name: 'coach', conversationId: coach[1] }
  const adjust = /^#\/coach\?workout=([a-f0-9]{32})&version=([1-9]\d*)$/.exec(hash)
  if (adjust) return { name: 'coach', target: { workout_id: adjust[1], version: Number(adjust[2]) } }
  const proposal = /^#\/propositions\/([a-f0-9]{32})\/modifier$/.exec(hash)
  if (proposal) return { name: 'editor', proposalId: proposal[1] }
  if (hash === href.fouleeTransfer || hash.startsWith(`${href.fouleeTransfer}?`)) {
    // Borne la taille avant de conserver ou décoder le contenu du lien.
    return { name: 'fouleeTransfer', query: hash.length <= 192 * 1024 ? hash.slice(href.fouleeTransfer.length + 1) : '' }
  }
  if (hash === href.fouleeWorkout) return { name: 'editor', fromFoulee: true }
  if (hash === href.newWorkout) return { name: 'editor' }
  const match = /^#\/seances\/([a-f0-9]{32})(\/modifier)?(?:\?version=([1-9]\d*))?$/.exec(hash)
  if (match) return match[2] ? { name: 'editor', id: match[1] } : { name: 'workout', id: match[1], version: match[3] ? Number(match[3]) : undefined }
  return { name: 'today' }
}

export const href = {
  today: '#/',
  settings: '#/reglages',
  treadmill: '#/reglages?tapis=1',
  direct: '#/direct',
  courseTest: '#/test',
  recordings: '#/bilans',
  report: (id: string) => `#/bilans/${id}`,
  planning: '#/planning',
  prepareProgramme: '#/planning?preparer=programme',
  planningWeek: (week: string, day?: string) => `#/planning?semaine=${week}${day ? `&jour=${day}` : ''}`,
  planningMonth: (month?: string, day?: string) => month ? `#/planning?mois=${month}${day ? `&jour=${day}` : ''}` : '#/planning?vue=mois',
  outdoor: (week: string, day: string, id: string) => `#/planning?semaine=${week}&jour=${day}&sortie=${id}`,
  planningReport: (id: string) => `#/planning?bilan=${id}`,
  workoutReports: (id: string) => `#/bilans?seance=${id}`,
  coach: '#/coach',
  coachReport: (id: string) => `#/coach?bilan=${id}`,
  library: '#/seances',
  myWorkouts: '#/seances?vue=mes',
  catalog: '#/seances?vue=catalogue',
  coachCreate: '#/coach?creer=seance',
  coachProgress: '#/coach?objectif=bilan',
  coachGoal: '#/coach?objectif=definir',
  coachConversation: (id: string) => `#/coach?conversation=${id}`,
  coachAdjust: (id: string, version: number) => `#/coach?workout=${id}&version=${version}`,
  editProposal: (id: string) => `#/propositions/${id}/modifier`,
  newWorkout: '#/seances/nouvelle',
  fouleeWorkout: '#/seances/import-foulee',
  fouleeTransfer: '#/seances/depuis-foulee',
  workout: (id: string) => `#/seances/${id}`,
  editWorkout: (id: string) => `#/seances/${id}/modifier`,
}

export function navigate(to: string) {
  if (location.hash !== to) location.hash = to
}

export function isPlanningDayLink(to: string) {
  const route = parse(to)
  return route.name === 'planning' && !!route.week && !!route.day
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(location.hash))
  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash))
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}
