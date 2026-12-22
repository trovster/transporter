import {
  ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUp01Icon, GridViewIcon, HandIcon, PauseIcon, PerspectiveIcon, PlayIcon, Refresh01Icon,
  RulerIcon, SquareLock01Icon, Timer01Icon, StarIcon, Undo02Icon, VolumeHighIcon, VolumeMute02Icon,
} from '@hugeicons/core-free-icons'

type Icon = readonly (readonly [string, { readonly [key: string]: string | number }])[]

/** Hugeicons are `[tag, attributes][]` trees: render one to an inline SVG string that inherits `currentColor` and the font size. */
const svg = (icon: Icon) =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true" focusable="false">${icon
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${v}"`).join(' ')}/>`)
    .join('')}</svg>`

export const icons = {
  up: svg(ArrowUp01Icon), down: svg(ArrowDown01Icon), left: svg(ArrowLeft01Icon), right: svg(ArrowRight01Icon),
  hand: svg(HandIcon), unload: svg(Undo02Icon), retry: svg(Refresh01Icon), jobs: svg(GridViewIcon), rush: svg(Timer01Icon), lock: svg(SquareLock01Icon), star: svg(StarIcon),
  pause: svg(PauseIcon), play: svg(PlayIcon), sound: svg(VolumeHighIcon), muted: svg(VolumeMute02Icon), side: svg(RulerIcon), orbit: svg(PerspectiveIcon),
}
