import type { Game } from '../game/Game'
import { icons } from '../game/icons'
import type { Control } from '../game/Input'
import { loadRush, loadStars, rushOpen } from '../game/Storage'
import type { Car } from '../sim/Car'
import { JOBS, SHIFTS, metres, shiftOf } from '../sim/Jobs'
import type { Job } from '../sim/Jobs'
import type { Load } from '../sim/Load'
import { LEVERS, RIG } from '../sim/Rig'
import type { Lever } from '../sim/Rig'
import { BAYS } from '../sim/Rush'
import { CARS } from '../sim/Shapes'
import type { CarType } from '../sim/Shapes'

const LEVER_TEXT: Record<Lever, { name: string; label: string; keys: string; up: string; down: string }> = {
  front: { name: 'upper deck, front', label: 'Upper<br>front', keys: 'QA', up: 'Raise', down: 'Lower' },
  rear: { name: 'upper deck, rear', label: 'Upper<br>rear', keys: 'WS', up: 'Raise', down: 'Lower' },
  lower: { name: 'lower deck, rear', label: 'Lower<br>rear', keys: 'ED', up: 'Raise', down: 'Lower' },
  ramps: { name: 'tail ramps', label: 'Tail<br>ramps', keys: 'RF', up: 'Fold', down: 'Unfold' },
  extra: { name: 'upper deck, middle', label: 'Upper<br>middle', keys: 'TG', up: 'Raise', down: 'Lower' },
}
const colour = (paint: number) => '#' + paint.toString(16).padStart(6, '0')
const points = (poly: readonly (readonly [number, number])[]) => poly.map(([x, y]) => `${x.toFixed(2)},${(2.05 - y).toFixed(2)}`).join(' ')

/** A car's side profile, straight from the sim. Every car shares one scale, so lengths and heights can be compared. */
function silhouette(type: CarType) {
  const { body, cabin, length, overhang, wheelbase, wheel } = CARS[type], front = length - overhang
  const wheels = [front, front - wheelbase].map(x => `<circle cx="${x.toFixed(2)}" cy="${(2.05 - wheel).toFixed(2)}" r="${wheel}"/>`).join('')
  return `<svg viewBox="0 0 ${length} 2.07" style="width:${(length * 0.68).toFixed(2)}em" aria-hidden="true"><polygon class="glass" points="${points(cabin)}"/><polygon points="${points(body)}"/><g class="tyres">${wheels}</g></svg>`
}
const stars = (n: number, label = true) => `<span class="stars"${label ? ` role="img" aria-label="${n} of 3 stars"` : ' aria-hidden="true"'}>${[0, 1, 2].map(i => `<i class="${i < n ? 'won' : ''}">${icons.star}</i>`).join('')}</span>`

/** What a job is made of, in a few words. */
const about = ({ cars, limit, rig, drop }: Job) => `${drop ? `${drop.off.length} of ${cars.length} cars off` : `${cars.length} cars`}${rig === 'split' ? ', split deck' : rig ? ', headrack' : ''}, ${metres(limit)}`

/** The next step of the first job, and the control it needs. */
function coach(load: Load): [text: string, control?: Control | 'cars'] {
  const { rig, active } = load, up = load.cars.find(c => c.deck === 'upper'), low = load.cars.find(c => c.deck === 'lower')
  if (load.rampsBusy) return ['Keep holding <b>Come on</b> until the car is right up on the deck', 'on']
  const parking = active?.aboard && (load.gap() ?? 9) > 0.6 && active.s < RIG.length - 0.6 && !(up && low && active !== low)
  if (!up && !low) {
    if (!rig.docked) return ['Hold <b>lever 2</b> down until the upper deck rests on the lower one', 'rearDown']
    if (!active) return ['Tap a waiting car to call it to the ramps', 'cars']
    return ['Hold <b>Come on</b> to drive it up to the top deck', 'on']
  }
  if (up && !low) {
    if (parking && active === up) return ['Bring it forward. The beeps get faster as the gap closes, so ease off near the end', 'on']
    if (rig.rear < 2.55) return ['Hold <b>lever 2</b> up to make room underneath', 'rearUp']
    if (active === up || !active) return ['Tap the other car', 'cars']
    return ['Hold <b>Come on</b> to drive it in underneath', 'on']
  }
  if (load.cars.some(c => !c.deck)) return active?.deck ? ['Tap the other car', 'cars'] : ['Hold <b>Come on</b> to drive it aboard', 'on']
  if (parking && active === low) return ['Bring it forward, gently', 'on']
  if (rig.ramps < 1) return ['Fold the ramps away with <b>lever 4</b>', 'rampsUp']
  return load.problem ? ['Lower the decks until the load is under the limit', 'frontDown'] : ['All aboard and under the limit. Press <b>Send</b>', 'send']
}

/** Fades out the inline loading screen (#splash in index.html): fill its bar, then fade. */
export function dismissSplash() {
  const splash = document.getElementById('splash')
  if (!splash) return
  const fill = document.getElementById('splash-fill')
  if (fill) Object.assign(fill.style, { transition: 'width .2s ease-out', width: '100%' })
  setTimeout(() => { splash.classList.add('done'); setTimeout(() => splash.remove(), 500) }, 250)
}

export class UI {
  private game: Game
  private root: HTMLElement
  private screen = ''
  private manifest: Load | null = null
  private listed = ''
  private seen = 0
  private toastUntil = 0
  private text = ''

  constructor(parent: HTMLElement, game: Game) {
    this.game = game
    const base = import.meta.env.BASE_URL
    const root = this.root = document.createElement('div')
    root.className = 'ui'
    root.innerHTML = `
      <section class="title" aria-label="Transporter">
        <h1><img src="${base}assets/ui/logo.webp" alt="Transporter: Get every car on board." draggable="false"></h1>
        <div class="actions">
          <button class="big go" data-do="start">${icons.play}<span></span></button>
          <button class="big plain" data-do="jobs">${icons.jobs}<span>Choose a job</span></button>
          <button class="big plain" data-do="rush">${icons.rush}<span>Yard Rush</span></button>
        </div>
      </section>
      <section class="jobs" aria-label="Choose a job">
        <header><button class="round" data-do="title" aria-label="Back to the title screen">${icons.left}</button><h2>Jobs</h2><span class="total"></span></header>
        <div class="shifts">${SHIFTS.map((shift, s) => `<div class="shift s${s}"><h3>${shift}</h3>${JOBS.map((_, i) => shiftOf(i) === s ? `<button class="job" data-job="${i}"></button>` : '').join('')}</div>`).join('')}
          <button class="rush" data-do="rush"></button></div>
      </section>
      <div class="hud">
        <div class="where"><small></small><b></b><div class="bays" role="img">${'<i></i>'.repeat(BAYS)}<s></s></div></div>
        <div class="sign" role="img"><b></b><span></span></div>
        <div class="cars" role="group" aria-label="Cars"></div>
        <div class="message" role="status"></div>
        <div class="bank" role="group" aria-label="Deck levers">${LEVERS.map((lever, i) => {
          const { name, label, keys, up, down } = LEVER_TEXT[lever]
          return `<div class="lever" data-lever="${lever}">
            <button data-hold="${lever}Up" aria-label="${up} ${name} (lever ${i + 1})">${icons.up}<kbd>${keys[0]}</kbd></button>
            <div class="slot"><i></i><em>${i + 1}</em></div>
            <button data-hold="${lever}Down" aria-label="${down} ${name} (lever ${i + 1})">${icons.down}<kbd>${keys[1]}</kbd></button>
            <span>${label}</span></div>`
        }).join('')}</div>
        <div class="drive">
          <div class="finish">
            <button class="unload" data-do="unload">${icons.unload}<span>Unload</span></button>
            <button class="send" data-do="send"><span>Send</span><small></small></button>
          </div>
          <div class="gap" aria-hidden="true"><i></i><b></b></div>
          <div class="wave">
            <button class="back" data-hold="back">${icons.down}<span>Back</span></button>
            <button class="on" data-hold="on">${icons.hand}<span>Come on</span></button>
          </div>
        </div>
      </div>
      <nav class="tools" aria-label="Game">
        <button class="round side" data-do="side"></button>
        <button class="round mute" data-do="mute"></button>
        <button class="round pause" data-do="pause" aria-label="Pause">${icons.pause}</button>
      </nav>
      <section class="card paused" role="dialog" aria-modal="true" aria-label="Paused"><div>
        <small></small><h2>Paused</h2>
        <button class="big go" data-do="pause">${icons.play}<span>Resume</span></button>
        <button class="big plain" data-do="restart">${icons.retry}<span>Restart job</span></button>
        <button class="big plain" data-do="jobs">${icons.jobs}<span>Jobs</span></button>
      </div></section>
      <section class="card results" role="dialog" aria-modal="true" aria-label="Job done"><div>
        <small></small><h2></h2><div class="score"></div><ul></ul>
        <button class="big go" data-do="next">${icons.play}<span></span></button>
        <button class="big plain" data-do="restart">${icons.retry}<span>Load it again</span></button>
        <button class="big plain" data-do="jobs">${icons.jobs}<span>Jobs</span></button>
      </div></section>`
    parent.append(root)

    const actions: Record<string, () => void> = {
      start: () => game.start(), rush: () => game.start('rush'), jobs: () => game.showJobs(), title: () => game.title(), unload: () => game.unload(), send: () => game.send(),
      side: () => { game.view.side = !game.view.side }, mute: () => game.mute(), pause: () => game.pause(), restart: () => game.begin(game.rush ? 'rush' : game.job),
      next: () => game.rush ? game.begin('rush') : game.job + 1 < JOBS.length ? game.begin(game.job + 1) : game.showJobs(),
    }
    root.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button')
      if (!button) return
      const { do: action, job, car } = button.dataset
      if (action) actions[action]()
      else if (job) game.start(Number(job))
      else if (car) game.select(game.load.cars[Number(car)])
      // Leave the keyboard to the game after a tap or click.
      if (e.detail) button.blur()
      this.update()
    })
    for (const el of root.querySelectorAll<HTMLElement>('[data-hold]')) game.input.bind(el, el.dataset.hold as Control)
    this.update()
  }
  private q<T extends HTMLElement>(selector: string) { return this.root.querySelector<T>(selector)! }

  private open(screen: string) {
    const { game } = this, { rush } = game, shift = rush ? 'Yard Rush' : shiftOf(game.job) === 3 ? `Overtime, job ${game.job + 1}` : `${SHIFTS[shiftOf(game.job)]} shift, job ${game.job + 1}`
    this.screen = screen
    this.root.dataset.screen = screen
    for (const [name, selector] of [['title', '.title'], ['jobs', '.jobs'], ['paused', '.paused'], ['results', '.results']]) this.q(selector).inert = this.q(selector).hidden = screen !== name
    this.q('.hud').inert = screen !== 'play'
    this.q('.hud').hidden = screen !== 'play' && screen !== 'paused'
    this.q('.tools').inert = screen === 'paused' || screen === 'results'
    if (screen === 'title') {
      const done = loadStars().length
      this.q('.title .go span').textContent = !done ? 'Start' : done < JOBS.length ? `Start job ${done + 1}` : 'Start again'
      this.q('.title [data-do=rush]').hidden = !rushOpen()
    }
    if (screen === 'jobs') this.listJobs()
    this.q('.where small').textContent = this.q('.paused small').textContent = this.q('.results small').textContent = shift
    this.q('.where b').textContent = this.name
    this.q('.bays').hidden = !rush
    this.q('.unload').hidden = !!rush || game.load.dropping
    this.q('.paused [data-do=restart] span').textContent = rush ? 'Start again' : 'Restart job'
    this.q('.results [data-do=restart]').hidden = !!rush
    if (screen === 'results' && rush) {
      this.q('.results h2').textContent = 'Yard full'
      this.q('.score').innerHTML = `<b>${rush.shipped}</b> ${rush.shipped === 1 ? 'car' : 'cars'} shipped`
      this.q('.results ul').innerHTML = `<li class="ok">${rush.sent} ${rush.sent === 1 ? 'transporter' : 'transporters'} sent</li>${game.result.best ? '<li class="ok">Your best rush yet</li>' : loadRush() ? `<li class="ok">Your best is ${loadRush()}</li>` : '<li>Send a load off before the yard fills up</li>'}`
      this.q('.results .go span').textContent = 'Play again'
    } else if (screen === 'results') {
      const { load, result } = game, last = game.job + 1 === JOBS.length
      this.q('.results h2').textContent = last ? 'Shift over' : result.stars === 3 ? 'Perfect load' : 'On its way'
      this.q('.score').innerHTML = stars(result.stars)
      const line = (ok: boolean, yes: string, no: string) => `<li class="${ok ? 'ok' : ''}">${ok ? yes : no}</li>`
      this.q('.results ul').innerHTML = line(true, load.dropping ? 'Every delivery made' : 'Every car on board', '') + line(!load.bumps, 'No bumps', `${load.bumps} ${load.bumps === 1 ? 'bump' : 'bumps'}`) +
        (load.dropping ? line(load.trips <= load.par, 'Nothing moved that could stay', 'Took off more cars than it needed') : line(!load.unloads, 'Loaded first time', 'Unloaded and started again'))
      this.q('.results .go span').textContent = last ? 'All jobs' : 'Next job'
    }
    // Move the keyboard into whatever just opened.
    if (screen !== 'play') this.root.querySelector<HTMLElement>('section:not([hidden]) .go, section:not([hidden]) .job:not(:disabled)')?.focus({ preventScroll: true })
    else (document.activeElement as HTMLElement | null)?.blur()
  }
  /** What is being played. */
  private get name() { const { rush, job } = this.game; return rush ? `${rush.shipped} shipped` : JOBS[job].name }
  private listJobs() {
    const best = loadStars()
    this.q('.total').innerHTML = `${icons.star} ${best.reduce((a, b) => a + b, 0)} / ${JOBS.length * 3}`
    for (const el of this.root.querySelectorAll<HTMLButtonElement>('[data-job]')) {
      const i = Number(el.dataset.job), job = JOBS[i], open = i <= best.length
      el.disabled = !open
      el.innerHTML = `<em>${i + 1}</em><b>${job.name}</b><small>${about(job)}</small>${open ? stars(best[i] ?? 0) : `<span class="lock" role="img" aria-label="Locked">${icons.lock}</span>`}`
    }
    const card = this.q<HTMLButtonElement>('.shifts .rush'), record = loadRush()
    card.disabled = !rushOpen()
    card.innerHTML = `<b>Yard Rush</b><small>Cars keep arriving. Load what fits, send it off, and don’t let the yard fill up.</small><span>${card.disabled ? `${icons.lock} Finish job 1 to open` : record ? `${icons.star} Best: ${record} shipped` : `${icons.play} Play`}</span>`
  }
  private listCars(load: Load, cars: Car[]) {
    const el = this.q('.cars')
    el.classList.toggle('many', cars.length > 6)
    el.innerHTML = cars.map(car => `<button data-car="${load.cars.indexOf(car)}" class="${car.drop ? 'off' : ''}" style="--paint:${colour(this.game.paint(car))}">${silhouette(car.type)}</button>`).join('')
  }
  /** Shows the levers this transporter has. The fifth one does a different job on each. */
  private listLevers({ rig }: Load) {
    const { joint, length } = rig.kind, rack = !!joint && joint.at > length, lever = this.q('[data-lever=extra]')
    lever.hidden = !joint
    this.q('.hud').classList.toggle('five', !!joint)
    lever.querySelector('span')!.innerHTML = rack ? 'Head<br>rack' : LEVER_TEXT.extra.label
    lever.querySelectorAll('button').forEach((el, i) => { el.ariaLabel = `${i ? 'Lower' : 'Raise'} ${rack ? 'headrack, nose' : LEVER_TEXT.extra.name} (lever 5)` })
  }

  /** Called every frame. Only touches what has changed. */
  update() {
    const { game } = this, { load, state } = game
    const screen = game.paused ? 'paused' : state === 'title' || state === 'jobs' || state === 'results' ? state : 'play'
    if (screen !== this.screen) this.open(screen)
    set(this.q('.mute'), game.muted ? icons.muted : icons.sound, game.muted ? 'Turn sound on' : 'Mute sound')
    if (screen !== 'play') return
    const { rush } = game
    if (this.manifest !== load) { this.manifest = load; this.listed = ''; this.listLevers(load); this.open(screen) }
    put(this.q('.where b'), this.name)
    if (rush) {
      const { full, next, every } = rush, bays = this.q('.bays'), label = `${full} of ${BAYS} bays taken`
      if (bays.ariaLabel !== label) {
        bays.ariaLabel = bays.title = label
        bays.classList.toggle('full', full === BAYS)
        for (let i = 0; i < BAYS; i++) bays.children[i].classList.toggle('taken', i < full)
      }
      bays.style.setProperty('--next', (1 - next / every).toFixed(3))
    }
    set(this.q('.side'), game.view.side ? icons.orbit : icons.side, game.view.side ? 'Leave the side view' : 'Side view')
    const ready = state === 'loading'
    this.root.classList.toggle('ready', ready || state === 'unloading')
    if (!ready && state !== 'unloading') { this.speak('', null); return }
    // A rush only lists the cars still to load, or there would be too many.
    const cars = rush ? load.cars.filter(c => !c.aboard || c === load.active) : load.cars, listed = cars.map(c => c.paint).join()
    if (this.listed !== listed) { this.listed = listed; this.listCars(load, cars) }

    cars.forEach((car, i) => {
      const el = this.q('.cars').children[i] as HTMLElement, where = car.aboard ? 'aboard' : car.deck ? 'on the ramps' : car.out ? 'at the ramps' : car.drop ? 'delivered' : 'waiting'
      el.classList.toggle('active', car === load.active)
      el.classList.toggle('aboard', car.drop ? !car.deck && !car.out : car.aboard)
      const label = `${car.spec.name}, ${car.drop && car.deck ? 'gets off here, ' : ''}${where}`
      if (el.ariaLabel !== label) el.ariaLabel = el.title = label
    })
    const height = load.top[1], over = height > load.limit + 0.0005, sign = this.q('.sign'), shown = height.toFixed(2)
    if (sign.dataset.shown !== shown + load.limit) {
      sign.dataset.shown = shown + load.limit
      sign.ariaLabel = `Height ${shown} metres, limit ${load.limit} metres`
      sign.children[0].textContent = `${shown} m`
      sign.children[1].textContent = `Limit ${metres(load.limit)}`
      sign.classList.toggle('over', over)
    }
    for (const lever of load.rig.levers) {
      const [min, max] = load.rig.range(lever)
      this.q(`[data-lever=${lever}] .slot`).style.setProperty('--v', ((load.rig[lever] - min) / (max - min)).toFixed(3))
    }
    const problem = load.problem, send = this.q('.send')
    send.classList.toggle('ok', !problem)
    put(send.children[1], problem ?? 'Ready to go')
    this.q<HTMLButtonElement>('.unload').disabled = !load.loaded
    this.q<HTMLButtonElement>('.on').disabled = this.q<HTMLButtonElement>('.back').disabled = !load.active

    const gap = game.canDrive && load.active?.deck ? load.gap() : null, meter = this.q('.gap')
    meter.classList.toggle('on', gap !== null)
    if (gap !== null) {
      meter.style.setProperty('--g', Math.min(1, gap / 1.5).toFixed(2))
      meter.classList.toggle('close', gap < 0.2)
      put(meter.children[1], gap < 0.995 ? `${Math.round(gap * 100)} cm` : `${gap.toFixed(1)} m`)
    }

    // A fresh message shows for a few seconds, then the tutorial or the job's hint returns.
    if (game.messages !== this.seen) { this.seen = game.messages; this.toastUntil = performance.now() + 2600 }
    if (performance.now() < this.toastUntil && game.message) this.speak(game.message, null, true)
    else {
      game.message = ''
      if (rush) this.speak(rush.sent || load.loaded ? '' : 'Send a load off whenever you like. It’s over when a car arrives and every bay is taken', null)
      else if (game.job === 0 && ready) { const [text, control] = coach(load); this.speak(text, control ?? null) }
      else this.speak((load.dropping ? !load.trips : load.cars.filter(c => c.deck).length < 2) ? JOBS[game.job].hint : '', null)
    }
  }
  private speak(text: string, control: string | null, urgent = false) {
    const key = text + control + urgent
    if (key === this.text) return
    this.text = key
    const el = this.q('.message')
    el.innerHTML = text
    el.classList.toggle('show', !!text)
    el.classList.toggle('urgent', urgent)
    this.root.querySelectorAll('.point').forEach(e => e.classList.remove('point'))
    if (control) this.q(control === 'cars' ? '.cars' : control === 'send' ? '.send' : `[data-hold=${control}]`).classList.add('point')
  }
}
function put(el: Element, text: string) { if (el.textContent !== text) el.textContent = text }
function set(el: HTMLElement, icon: string, label: string) { if (el.ariaLabel !== label) { el.innerHTML = icon; el.ariaLabel = el.title = label } }
