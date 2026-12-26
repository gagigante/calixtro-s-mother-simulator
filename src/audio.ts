import type { DragEvent, DragRace } from './drag'
import type { Race } from './simulation'
const raceTracks = [
  { title: 'Eu queria mudar', path: 'eu-queria-mudar' },
  { title: 'Carro de malandro', path: 'carro-de-malandro' },
  { title: 'Estilo cachorro', path: 'estilo-cachorro' },
  { title: 'Chevette com nitro', path: 'chevette-com-nitro' },
]
const tracks = [
  ...raceTracks,
  { title: 'Menu principal', path: 'menu' },
  { title: 'Garagem', path: 'garagem' },
]
export const songs = tracks.map(({ title }) => title)
export const raceSongCount = raceTracks.length
export const menuTheme = raceSongCount
export const garageTheme = menuTheme + 1

const silence =
  'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA' +
  'gICA'.repeat(133)
// Browsers refuse to play sound until the visitor interacts with the page or trusts the site.
export function soundAllowed() {
  return new Audio(silence).play().then(
    () => true,
    () => false,
  )
}

function effect(name: string) {
  const path = '/audio/' + name
  if (!document.createElement('audio').canPlayType('audio/ogg; codecs="opus"'))
    return new Audio(path + '.wav')

  const audio = new Audio(path + '.ogg')
  // Keep the same element, including loop and volume settings, if the Ogg fails.
  audio.addEventListener(
    'error',
    () => {
      const playing = !audio.paused
      audio.src = path + '.wav'
      if (playing) audio.play().catch(() => {})
    },
    { once: true },
  )
  return audio
}

// Short sounds made by scripts/synth-sfx.mjs. Only the quarter mile loads them.
const strip: Partial<Record<DragEvent, [name: string, gain: number, rate?: number]>> = {
  shift: ['shift', 0.6],
  perfect: ['shift', 0.95, 1.16],
  refused: ['shift', 0.4, 0.7],
  hole: ['thud', 1],
  land: ['thud', 0.9, 0.8],
  bump: ['thud', 0.45, 1.5],
  cones: ['cones', 0.8],
  under: ['whoosh', 0.8],
  jump: ['whoosh', 0.7, 0.75],
  blown: ['blown', 1],
  water: ['splash', 1],
  sneeze: ['sneeze', 0.85],
}

export class AudioDeck {
  private effects = Object.fromEntries(
    ['boost', 'engine', 'skid', 'crash', 'click'].map((key) => [key, effect(key)]),
  )
  private custom = new Map<number, string>()
  private files = new Map<number, string>()
  private music = new Audio()
  private deferHosted = true
  private active = -1
  private muted = false
  private volume = 0.75
  private fx = 0.75
  private turbo = false
  private pressure = 0
  private paused = false
  private pendingSong?: number
  constructor() {
    this.music.loop = true
    // setLevels enables eager loading the first time effects are audible.
    for (const a of Object.values(this.effects)) a.preload = 'none'
    this.effects.engine.loop = true
    this.effects.engine.preservesPitch = false
    this.effects.skid.loop = true
    const bundled = import.meta.glob<string>('./music/*.mp3', {
      query: '?url',
      eager: true,
      import: 'default',
    })
    tracks.forEach(({ path }, i) => {
      const src = bundled['./music/' + path + '.mp3']
      if (src) this.files.set(i, src)
    })
    void this.loadHosted()
  }
  prepareOpening() {
    if (!this.muted && this.fx) this.effects.wind = effect('wind')
  }
  prepareDrag() {
    for (const name of ['spool', ...Object.values(strip).map(([name]) => name)]) {
      if (this.effects[name]) continue
      const audio = new Audio('/audio/' + name + '.wav')
      audio.preload = this.effects.engine.preload
      audio.muted = this.muted
      // The turbo whistles for as long as it holds pressure, and its note follows the gauge.
      if (name === 'spool') {
        audio.loop = true
        audio.preservesPitch = false
      }
      this.effects[name] = audio
    }
  }
  drag(r: DragRace) {
    for (const event of r.events) {
      if (event === 'crash') this.impact(r, true)
      const sound = strip[event]
      if (!sound) continue
      let [name, gain, rate = 1] = sound
      if (event === 'sneeze') {
        // More pressure makes a louder and deeper sneeze.
        const full = Math.min(1, r.released / 30)
        gain *= 0.3 + 0.7 * full
        rate = 1.3 - 0.35 * full
        // Restarting the whistle under the sneeze hides where its loop begins.
        this.effects.spool.currentTime = 0
      }
      this.effects[name].playbackRate = rate
      this.play(name, gain)
    }
    r.events.length = 0
  }
  // Tracks bundled from src/music win; the rest come from the bucket when the Worker lists them.
  private async loadHosted() {
    try {
      const hosted: string[] = await (await fetch('/music/')).json()
      tracks.forEach(({ path }, i) => {
        if (!this.files.has(i) && hosted.includes(path + '.mp3')) this.files.set(i, `/music/${path}.mp3`)
      })
      if (this.active >= 0 && !this.music.getAttribute('src')) this.select(this.active)
    } catch {
      // The Vite dev server has no Worker, so there is no hosted soundtrack.
    }
  }
  waitForGesture() {
    // prime() replaces the music source, so skip the download while waiting.
    this.music.preload = 'none'
  }
  // Safari only lets an element start by itself later if it has already played during a gesture.
  prime() {
    this.music.src = silence
    this.music.preload = 'auto'
    this.music.play().catch(() => {})
    this.select(this.active)
  }
  unlock() {
    if (!this.paused && this.music.paused) this.select(this.active)
  }
  setLevels(muted: boolean, music: number, fx: number) {
    this.muted = muted
    if (!muted && fx > 0 && this.effects.engine.preload === 'none')
      for (const a of Object.values(this.effects)) a.preload = 'auto'
    this.fx = fx / 100
    this.volume = music / 100
    this.music.volume = this.muted ? 0 : this.volume
    // Once sound has been enabled, keep tracks running through subsequent mutes.
    if (this.deferHosted && !muted && music > 0) {
      this.deferHosted = false
      if (this.active >= 0 && !this.music.hasAttribute('src')) this.select(this.active)
    }
    for (const a of Object.values(this.effects)) a.muted = muted
  }
  play(key: string, gain = 1) {
    const a = this.effects[key]
    if (a.preload === 'none') return
    a.currentTime = 0
    a.volume = this.fx * gain
    if (!this.muted) a.play().catch(() => {})
  }
  impact(r: Race, fatal = false) {
    const force = r.impact?.strength ?? 0
    this.effects.crash.playbackRate = 1.32 - force * 0.48
    this.play('crash', (fatal ? 0.45 : 0.12) + force * 0.55)
  }
  syncWind(remaining: number, start = false) {
    const { wind } = this.effects
    if (!wind) return
    if (!remaining || document.hidden || this.muted || !this.fx) {
      wind.pause()
      return
    }
    // An Ogg served without byte ranges can report Infinity. Play it, but only seek to a finite time.
    const time = wind.duration - remaining
    if (Number.isFinite(time) && Math.abs(wind.currentTime - time) > 0.25)
      wind.currentTime = Math.max(0, time)
    if (start) {
      wind.volume = this.fx
      wind.play().catch(() => {})
    }
  }
  has(i: number) {
    return this.custom.has(i) || this.files.has(i)
  }
  add(i: number, file: File) {
    const old = this.custom.get(i)
    if (old) URL.revokeObjectURL(old)
    this.custom.set(i, URL.createObjectURL(file))
    if (i === this.active) this.select(i)
  }
  chooseSong(i: number) {
    if (!this.paused) return this.select(i)
    // Browsers download paused audio as soon as src changes. Preload only the
    // settled choice. Resume still selects the latest track in the user gesture.
    this.active = i
    clearTimeout(this.pendingSong)
    this.pendingSong = window.setTimeout(() => this.select(i), 120)
  }
  select(i: number) {
    clearTimeout(this.pendingSong)
    this.active = i
    const src = this.custom.get(i) ?? this.files.get(i)
    if (!src || (this.deferHosted && src.startsWith('/music/'))) {
      this.music.pause()
      this.music.removeAttribute('src')
      return
    }
    if (this.music.getAttribute('src') !== src) this.music.src = src
    if (!this.paused) this.music.play().catch(() => {})
  }
  update(r: Race) {
    if (!this.fx && this.effects.engine.preload === 'none') return
    const { engine, skid } = this.effects
    // A failed source stays in error until reloaded. Gesture rejections leave error clear.
    if (!this.muted && engine.paused && !engine.error) engine.play().catch(() => {})
    const speed = Math.abs(r.speed)
    const gear = Math.min(5, Math.floor(speed / 48))
    const coasting = r.mode === 'street' && !r.throttle && !(r.braking && r.speed < 0)
    engine.playbackRate = (coasting ? 0.62 : 0.74) + Math.min(1.22, (speed - gear * 38) * 0.011)
    engine.volume = this.fx * (r.boosting ? 0.72 : coasting ? 0.21 : 0.49)
    if (r.mode === 'drag') {
      // The note follows the tachometer and dies with the engine.
      const { rpm, out, cut } = r as DragRace
      engine.playbackRate = 0.45 + (rpm / 7000) * 1.5
      engine.volume =
        this.fx * (out ? Math.min(0.4, rpm / 7000) : cut > 0 ? 0.3 : r.boosting ? 0.78 : 0.6)
      this.whistle((r as DragRace).pressure)
    }
    const slip = Math.abs(r.slideAngle)
    if (r.drifting || (slip > 0.13 && speed > 30) || (r.scrape && speed > 12)) {
      if (!this.muted && skid.paused && !skid.error) this.play('skid')
      skid.volume = this.fx * (r.scrape ? 0.65 : Math.min(0.82, 0.18 + 1.3 * slip))
    } else skid.pause()
    if (r.boosting && !this.turbo) this.play('boost')
    this.turbo = r.boosting
  }
  private whistle(pressure: number) {
    const { spool } = this.effects
    if (!spool) return
    const full = Math.min(1, Math.max(0, pressure / 30))
    // It is loudest while the pressure climbs and settles once the turbo is full.
    const climbing = pressure > this.pressure + 0.02
    this.pressure = pressure
    if (!full) return spool.pause()
    spool.playbackRate = 0.55 + 0.75 * full
    spool.volume = this.fx * full * (climbing ? 0.2 : 0.13)
    if (!this.muted && spool.paused && !spool.error) spool.play().catch(() => {})
  }
  stop(paused = false) {
    this.paused = paused
    this.turbo = false
    for (const key of ['skid', 'boost', 'engine', 'spool']) this.effects[key]?.pause()
    if (paused) this.music.pause()
    else this.select(this.active)
  }
}
