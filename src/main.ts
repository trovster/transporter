import './style.css'
import { Game } from './game/Game'
import { setUnlocked } from './game/Storage'
import { JOBS } from './sim/Jobs'
import { UI, dismissSplash } from './ui/UI'

// iOS home-screen apps under the translucent status bar can lay out one status bar short of the screen, leaving a strip at the
// bottom, and report it inconsistently. A full-screen app is the size of the screen, so when the window is full width, size the
// game from the screen (--app-h) instead of the viewport, as page content: iOS doesn't paint position: fixed in that strip.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  const root = document.documentElement
  root.classList.add('standalone')
  const fit = () => {
    const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height), w = root.clientWidth
    root.style.setProperty('--app-h', w === short ? `${long}px` : w === long ? `${short}px` : '100%')
  }
  new ResizeObserver(fit).observe(root)
  addEventListener('load', fit)
}

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = '<canvas id="yard" aria-label="The loading yard. Tap a car to call it to the ramps."></canvas>'
// ?job=5 goes straight to job 5, open or not, and ?job=rush to Yard Rush.
const query = new URLSearchParams(location.search), wanted = query.get('job'), jump = Number(wanted) - 1
setUnlocked(query.has('unlock'))
try {
  const game = new Game(app.querySelector('canvas')!, wanted === 'rush' ? wanted : jump in JOBS ? jump : null)
  const ui = new UI(app, game)
  game.onFrame = () => ui.update()
  dismissSplash()
  if (import.meta.env.DEV) Object.assign(window, { game })
  if (import.meta.hot) import.meta.hot.dispose(() => game.dispose())
} catch (error) {
  document.getElementById('splash')?.remove()
  app.innerHTML = '<div class="boot">The yard needs WebGL.<span>Turn on graphics acceleration and reload to play.</span></div>'
  console.error(error)
}

// Offline: sw.js (emitted by the build) precaches the whole game. Needs https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
