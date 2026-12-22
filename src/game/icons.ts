import {
  ArrowDown02Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowRightDoubleIcon, ArrowUp02Icon, HandIcon, Navigation06Icon,
  PauseIcon, PlayIcon, RefreshIcon, SteeringIcon, VolumeHighIcon, VolumeMute02Icon,
} from '@hugeicons/core-free-icons'

type Icon = readonly (readonly [string, { readonly [key: string]: string | number }])[]

/** Hugeicons are `[tag, attributes][]` trees: render one to an inline SVG string that inherits `currentColor` and the font size. */
export const svg = (icon: Icon) =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true" focusable="false">${icon
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${v}"`).join(' ')}/>`)
    .join('')}</svg>`

export const icons = {
  compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.3"/><path d="M17 7l-3 7-7 3 3-7z"/><path d="M17 7l-7 3 4 4z" fill="currentColor"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 21V4q4-2 8 0t8 0v10q-4 2-8 0t-8 0"/><path stroke="none" fill="currentColor" d="M4 4q2-1 4-1v3.5q-2 0-4 1zM8 6.5q2 0 4 1v3.3q-2-1-4-1zM4 10.8q2-1 4-1V13q-2 0-4 1zM12 4q2 1 4 1v3.5q-2 0-4-1zM16 8.5q2 0 4-1v3.3q-2 1-4 1zM12 10.8q2 1 4 1V15q-2 0-4-1z"/></svg>',
  chevrons: svg(ArrowRightDoubleIcon), pause: svg(PauseIcon), play: svg(PlayIcon), sound: svg(VolumeHighIcon), muted: svg(VolumeMute02Icon),
  reset: svg(RefreshIcon), tilt: svg(SteeringIcon), left: svg(ArrowLeft01Icon), right: svg(ArrowRight01Icon), up: svg(ArrowUp02Icon),
  down: svg(ArrowDown02Icon), handbrake: svg(HandIcon), north: svg(Navigation06Icon),
}
