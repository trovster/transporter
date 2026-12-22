import { JOBS } from '../sim/Jobs'

const KEY = 'tp:stars'

/** Everything is open (`?unlock`). Never saved. */
let unlocked = false
export function setUnlocked(on: boolean) { unlocked = on }

/** Best stars for each job, in order: 0 for one that was skipped with `?unlock`. */
export function loadStars(): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (Array.isArray(saved) && saved.length <= JOBS.length && saved.every(n => n === 0 || n === 1 || n === 2 || n === 3)) return saved
  } catch { /* Unreadable or blocked: start a fresh profile. */ }
  return []
}

/** Records a finished job (from 0) and returns the new list. */
export function saveStars(job: number, stars: number) {
  const best = loadStars()
  if (!isOpen(job, best)) return best // reached with ?job=
  while (best.length < job) best.push(0)
  best[job] = Math.max(best[job] ?? 0, stars)
  try { localStorage.setItem(KEY, JSON.stringify(best)) } catch { /* Private mode or full: nothing to save to. */ }
  return best
}

/** Finishing a job opens the next. */
export const isOpen = (job: number, stars = loadStars()) => unlocked || job === 0 || stars[job - 1] > 0

/** Yard Rush: the most cars shipped. It opens once the first job has shown how a transporter works. */
export const rushOpen = () => isOpen(1)
export function loadRush() {
  try {
    const saved = Number(localStorage.getItem('tp:rush'))
    if (Number.isInteger(saved) && saved > 0) return saved
  } catch { /* Blocked. */ }
  return 0
}
export function saveRush(shipped: number) {
  try { localStorage.setItem('tp:rush', String(Math.max(loadRush(), shipped))) } catch { /* Nothing to save to. */ }
}
