// Regenerates the artwork in public/assets/ from brand/*.svg and the running game: node scripts/artwork.mjs [URL]
// (npm run artwork). Needs `npm run dev` running (default http://127.0.0.1:5173/), Chrome or Playwright's headless Chromium,
// and Python with Pillow (scripts/artwork.py finishes the job). See docs/artwork.md.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const URL_ = process.argv[2] ?? process.env.ARTWORK_URL ?? 'http://127.0.0.1:5173/'
const RAW = join(ROOT, 'node_modules/.cache/artwork')
const BG = '#16202c'
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const BIN = [process.env.CHROME_BIN, ...(existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : []), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!BIN) throw new Error('No Chrome found: set CHROME_BIN')
mkdirSync(RAW, { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'artwork-'))
const chrome = spawn(BIN, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
const done = (code = 0) => { chrome.kill('SIGKILL'); rmSync(profile, { recursive: true, force: true, maxRetries: 4 }); process.exit(code) }
for (let t = 0; !existsSync(join(profile, 'DevToolsActivePort')) || !readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').includes('\n'); t++) {
  if (t > 100) throw new Error('Chrome did not start')
  await new Promise(r => setTimeout(r, 100))
}
const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
let id = 0
const pending = new Map()
ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data)
  if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result) }
}
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
const open = async (url, width, height, transparent = false) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setDefaultBackgroundColorOverride', transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {})
  await send('Page.navigate', { url })
  await sleep(500)
}
const shot = async (file) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png', fromSurface: true })).data, 'base64'))
await send('Runtime.enable'); await send('Page.enable')

const svg = (name) => readFileSync(join(ROOT, 'brand', `${name}.svg`), 'utf8')
const page = (body, background = BG) => 'data:text/html;base64,' + Buffer.from(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:${background};display:grid;place-items:center;height:100vh;overflow:hidden">${body}`).toString('base64')

// 1. Icons: the mark on the brand background, square and full-bleed (iOS and Android apply their own corner masks).
for (const [file, size, fill] of [['favicon-32', 32, 1], ['apple-touch-icon', 180, 0.86], ['icon-192', 192, 0.86], ['icon-512', 512, 0.86]]) {
  await open(page(`<div style="width:${fill * 100}%">${svg('mark').replace('<svg ', '<svg style="display:block;width:100%" ')}</div>`), size, size)
  await shot(join(ROOT, 'public/assets/ui', `${file}.png`))
}

// 2. Logo: with and without the tagline (the splash draws its loading bar there), and where that tagline sits.
const [, , W, H] = svg('logo').match(/viewBox="([^"]+)"/)[1].split(' ').map(Number)
for (const name of ['logo', 'logo-blank']) {
  await open(page(svg(name).replace('<svg ', `<svg width="${W}" height="${H}" `), 'transparent'), W, H, true)
  await shot(join(RAW, `${name}.png`))
  if (name === 'logo') writeFileSync(join(RAW, 'logo.json'), JSON.stringify({ W, H, ...await run(`(({ x, y, width, height }) => ({ x, y, width, height }))(document.querySelector('.tagline').getBoundingClientRect())`) }))
}

// 3. Social card: the title scene, supersampled.
await open(URL_, 2400, 1260)
if (!(await run('document.title')).startsWith('Transporter')) { console.error(`${URL_} is not Transporter: pass the address that \`npm run dev\` printed`); done(1) }
await run(`new Promise((res, rej) => {
  const t0 = Date.now()
  const tick = () => document.querySelector('.ui') && !document.getElementById('splash') ? setTimeout(res, 600)
    : Date.now() - t0 > 60000 ? rej(new Error('game did not load')) : setTimeout(tick, 150)
  tick()
})`)
await run(`document.querySelectorAll('.title .actions, .tools').forEach(el => el.remove()); document.querySelector('.title img').style.width = '1060px'`)
await sleep(400)
await shot(join(RAW, 'og.png'))
ws.close(); chrome.kill('SIGKILL')

const py = spawnSync('python3', [join(ROOT, 'scripts/artwork.py')], { stdio: 'inherit' })
done(py.status ?? 1)
