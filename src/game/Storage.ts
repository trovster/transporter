import { JOBS } from '../sim/Jobs'

const KEY = 'tp:stars'

/** Best stars for each finished job, in order. A job is open once every job before it is finished. */
export function loadStars(): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (Array.isArray(saved) && saved.length <= JOBS.length && saved.every(n => n === 1 || n === 2 || n === 3)) return saved
  } catch { /* Unreadable or blocked: start a fresh profile. */ }
  return []
}

/** Records a finished job (from 0) and returns the new list. */
export function saveStars(job: number, stars: number) {
  const best = loadStars()
  if (job > best.length) return best // reached with ?job=, so there are gaps before it
  best[job] = Math.max(best[job] ?? 0, stars)
  try { localStorage.setItem(KEY, JSON.stringify(best)) } catch { /* Private mode or full: nothing to save to. */ }
  return best
}

export const isOpen = (job: number, stars = loadStars()) => job <= stars.length

/** Yard Rush: the most cars shipped. It opens once the first job has shown how a transporter works. */
export const rushOpen = () => loadStars().length > 0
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
