import './style.css'
import './workshop.css'
import { logo, icon, type Icon } from './art'
import { Race, challenges, district, districts, clamp, type Controls } from './simulation'
import { rivals, StreetRace } from './street'
import { checkpoints } from './course'
import { clock, streetHud, streetText } from './street-hud'
import { AudioDeck, garageTheme, menuTheme, raceSongCount, songs, soundAllowed } from './audio'
import { Display } from './display'
import { MenuScene } from './menu'
import { createPlayers, World, type Look } from './world'
import { Workshop } from './workshop'

type Screen =
  | 'home'
  | 'songs'
  | 'garage'
  | 'records'
  | 'options'
  | 'files'
  | 'help'
  | 'race'
  | 'pause'
  | 'over'
  | 'crash'
type Result = {
  score: number
  distance: number
  passes: number
  combo: number
  peak: number
  date: string
}
type Settings = Look & { mute: boolean; music: number; fx: number; song: number }
const cars = {
  fluence: { name: 'Renault Fluence', credits: 'renault_fluence.txt' },
  palio: { name: 'Fiat Palio Fire', credits: null },
  argo: { name: 'Fiat Argo', credits: 'fiat_argo.txt' },
  hb20: { name: 'Hyundai HB20', credits: 'hyundai_hb20.txt' },
  golf: { name: 'VW Golf Reels', credits: 'vw_golf.txt' },
} satisfies Record<Look['car'], { name: string; credits: string | null }>
const carOrder = Object.keys(cars) as Look['car'][]
const garageTitle = `Garagem <span class="garage-name">(Valdecyr's custom)</span>`
const defaults: Settings = {
  car: 'fluence',
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  quality: 1,
  camera: 0,
  mute: false,
  music: 75,
  fx: 75,
  song: 0,
}
function load<T>(key: string, initial: T): T {
  try {
    return JSON.parse(localStorage.getItem('calix.' + key) ?? 'null') ?? initial
  } catch {
    return initial
  }
}
const saved = load<Partial<Settings>>('settings', {})
const options: Settings = {
  car: carOrder.find((id) => id === saved.car) ?? defaults.car,
  reduced: saved.reduced ?? defaults.reduced,
  quality: saved.quality ?? defaults.quality,
  camera: saved.camera ?? defaults.camera,
  mute: saved.mute ?? defaults.mute,
  music: saved.music ?? defaults.music,
  fx: saved.fx ?? defaults.fx,
  song: saved.song ?? defaults.song,
}
let records = load<Result[]>('records', [])
const audio = new AudioDeck()
function save() {
  try {
    localStorage.setItem('calix.settings', JSON.stringify(options))
    localStorage.setItem('calix.records', JSON.stringify(records))
  } catch {
    notify('Armazenamento local indisponível')
  }
  audio.setLevels(options.mute, options.music, options.fx)
  document.body.classList.toggle('still', options.reduced)
}
const $ = (id: string) => document.getElementById(id)!
const ui = $('ui')
let display: Display | undefined
let menu: MenuScene | undefined
let players: ReturnType<typeof createPlayers>
let workshop: Workshop | undefined
let world: World | undefined
try {
  display = new Display()
  menu = new MenuScene(display)
} catch (error) {
  // Leave the HTML controls available even on browsers without WebGL 2.
  console.warn('Menu 3D indisponível', error)
  document.body.classList.add('flat-menu')
}
let view: Screen = 'home',
  prev: Screen = 'home',
  helpFrom: Screen = 'options'
let streetMode = false
let race = new Race(),
  selected = 0
let countdown = 0,
  crashTime = 0,
  lastResult: Result,
  newBest = false,
  trackTime = 0
let keys = new Set<string>(),
  touches = new Map<number, string>()
let message = 0
let waiting = false
const format = new Intl.NumberFormat('pt-BR')
const num = (n: number) => format.format(Math.floor(n))
const distance = (n: number) =>
  n >= 1000 ? (n / 1000).toFixed(2).replace('.', ',') + ' km' : num(n) + ' m'
function notify(s: string) {
  $('notice').textContent = s
  $('notice').classList.add('show')
  clearTimeout(message)
  message = window.setTimeout(() => $('notice').classList.remove('show'), 2600)
}
function utility() {
  $('utility').innerHTML =
    button('mute', options.mute ? 'Ativar som' : 'Silenciar', options.mute ? 'VolumeX' : 'Volume2') +
    (document.fullscreenEnabled
      ? button('full', 'Tela cheia', document.fullscreenElement ? 'Minimize' : 'Maximize')
      : '')
}
function button(cmd: string, label: string, img: Icon) {
  return `<button data-action="${cmd}" title="${label}" aria-label="${label}" class="square">${icon(img)}</button>`
}
function row(cmd: string, title: string, img: Icon, value = '') {
  return `<button class="row" data-action="${cmd}"><span>${icon(img)}</span>${title}${value ? '<b>' + value + '</b>' : '<em>' + icon('ChevronsRight') + '</em>'}</button>`
}
function hints(home = false) {
  return `<div class="hints"><span><kbd>${icon('ArrowUp')}</kbd><kbd>${icon('ArrowDown')}</kbd>Navegar</span><span><kbd>Enter</kbd>Selecionar</span>${home ? '' : '<span><kbd>Esc</kbd>Voltar</span>'}</div>`
}
function radio() {
  return `<div class="radio">${button('prev', 'Música anterior', 'ChevronLeft')}<button class="song" data-action="songs"><i>${[9, 17, 26, 13, 22, 10, 17].map((n) => '<u style="height:' + n / 26 + 'em"></u>').join('')}</i><span><small>Música da corrida</small><strong>${songs[options.song]}</strong></span></button>${button('next', 'Próxima música', 'ChevronRight')}</div>`
}
function panel(title: string, body: string, kicker = '', foot = '') {
  return `<div class="panel"><header>${button('back', 'Voltar', 'ArrowLeft')}<div>${kicker ? '<small>' + kicker + '</small>' : ''}<h1>${title}</h1></div></header>${body}${foot}</div><footer>${hints()}</footer>`
}
function choice(cmd: string, label: string, value: string) {
  return `<div class="row choice" data-action="${cmd}" tabindex="0" role="group"><span>${label}</span><div>${button(cmd + '-', 'Anterior', 'ChevronLeft')}<b>${value}</b>${button(cmd + '+', 'Próximo', 'ChevronRight')}</div></div>`
}
function modeHint() {
  return streetMode
    ? `${rivals.length} rivais · ${checkpoints.length} checkpoints. Use WASD ou os botões na tela.`
    : 'Desvie do trânsito. Uma batida e já era.'
}
function help() {
  return `<div class="guide">
 <p>Na infinita, desvie do trânsito. Uma batida e já era.<br>Na rua, passe pelos 7 checkpoints em ordem. Batidas custam tempo, mas você continua na prova.</p>
 ${[
   ['W / S', 'Acelerar / Frear'],
   ['A / D', 'Esquerda / Direita'],
   ['Espaço + direção', 'Drift'],
   ['Shift', 'Nitro'],
   ['C / M', 'Câmera / Música'],
   ['Esc', 'Pausar'],
 ]
   .map(([k, t]) => '<div><kbd>' + k + '</kbd>' + t + '</div>')
   .join('')}
 <p>Use WASD ou as setas. Na rua, segure W para acelerar e S para dar ré após parar. Alivie o gás para fechar a curva. No drift, acelere para abrir a traseira ou vire para o outro lado para alinhar. Use nitro junto com o acelerador. Na infinita, o carro acelera sozinho.</p></div>`
}
function screen() {
  switch (view) {
    case 'home':
      return `<section class="home">${logo}
        <nav aria-label="Menu principal">
          <button class="row" data-action="songs">Iniciar corrida</button>
          <button class="row" data-action="garage">${garageTitle}</button>
          <button class="row" data-action="records">Recordes</button>
          <button class="row" data-action="options">Opções</button>
        </nav>
      </section><footer>${hints(true)}${radio()}</footer>`
    case 'songs':
      return panel(
        'Modo e música',
        `<div class="modes">
          <button data-action="endless" aria-pressed="${!streetMode}">Infinita</button>
          <button data-action="street" aria-pressed="${streetMode}">Corrida de rua</button>
        </div><p class="rules">${modeHint()}</p>` +
          songs
            .slice(0, raceSongCount)
            .map((s, i) => row('start' + i, s, 'Disc3'))
            .join(''),
        'Escolha a corrida',
        `<div class="note">${icon('Flag')}<span>Selecione uma faixa para largar.${audio.has(selected) ? '' : '<br>Sem arquivo de áudio. Adicione em Opções.'}</span></div><button class="link" data-action="help">${icon('Gamepad2')} Como jogar</button>`,
      )
    case 'garage':
      return `<section class="workshop">
          <header>${button('back', 'Voltar', 'ArrowLeft')}<h1>${garageTitle}</h1></header>
          <div class="row choice" data-action="car" role="group" aria-label="Escolher carro">
            ${button('car-', 'Carro anterior', 'ChevronLeft')}
            <b aria-live="polite"></b>
            ${button('car+', 'Próximo carro', 'ChevronRight')}
          </div>
          <button class="row launch" data-action="songs">${icon('Flag')}Iniciar corrida</button>
          <a class="credits" target="_blank" rel="noopener">Créditos 3D</a>
        </section>`
    case 'options':
      return panel(
        'Opções',
        choice('music', 'Música', options.music + '%') +
          choice('fx', 'Efeitos', options.fx + '%') +
          choice('quality', 'Gráficos', ['Leve', 'Normal', 'Alto'][options.quality]) +
          choice('camera', 'Câmera', ['Próxima', 'Alta'][options.camera]) +
          choice('reduced', 'Movimento', options.reduced ? 'Reduzido' : 'Normal') +
          row('files', 'Arquivos de música', 'Music2') +
          row('help', 'Como jogar', 'Gamepad2'),
      )
    case 'help':
      return panel('Como jogar', help() + row('back', 'Voltar', 'ArrowLeft'))
    case 'files':
      return panel(
        'Trilha sonora',
        songs
          .map((s, i) =>
            row(
              'file' + i,
              s,
              audio.has(i) ? 'Check' : 'ArrowUpFromLine',
              audio.has(i) ? 'Trocar' : 'Carregar',
            ),
          )
          .join(''),
        'Arquivos de música',
        '<p class="sub">Escolha arquivos de áudio do dispositivo. Eles ficam disponíveis até recarregar a página.</p>',
      )
    case 'records':
      return panel(
        'Recordes',
        records.length
          ? `<div class="board">${records.map((r, i) => '<div><b>0' + (i + 1) + '</b><small>' + r.date + '</small><span>' + distance(r.distance) + '</span><strong>' + num(r.score) + ' pts</strong></div>').join('')}</div>`
          : '<div class="empty">' +
              icon('Trophy') +
              '<p>Nenhuma corrida registrada.<br>Marque seus primeiros pontos na pista.</p></div>',
        'Melhores corridas',
        row('songs', 'Iniciar corrida', 'Flag'),
      )
    case 'pause':
      return panel(
        'Pausa',
        row('resume', 'Continuar', 'Play') +
          row('retry', 'Reiniciar', 'RotateCcw') +
          choice('song', 'Música', songs[options.song]) +
          row('options', 'Opções', 'Settings') +
          row('home', 'Menu principal', 'House'),
        race instanceof StreetRace
          ? 'Corrida de rua · ' + race.position + 'º · ' + clock(race.time)
          : districts[district(race.s)] + ' • ' + distance(race.s),
      )
    case 'over':
      if (race instanceof StreetRace)
        return panel(
          race.position === 1 ? 'Vitória!' : race.position + 'º lugar',
          `<div class="result"><strong>${clock(race.time)}</strong><div>
        <span>Checkpoints<b>${race.gates} / ${checkpoints.length}</b></span><span>Batidas<b>${race.hits}</b></span>
        <span>Máxima<b>${Math.round(race.peak)} km/h</b></span></div></div>` +
            row('retry', 'Correr de novo', 'RotateCcw') +
            row('songs', 'Trocar modo', 'Flag') +
            row('home', 'Menu principal', 'House'),
          'Corrida de rua · Chegada',
        )
      return panel(
        'Fim de corrida',
        `<div class="result"><strong>${num(lastResult.score)} <small>pts</small></strong><div><span>Distância<b>${distance(lastResult.distance)}</b></span><span>Raspões<b>${lastResult.passes}</b></span><span>Desafios<b>${race.wins}</b></span><span>Máxima<b>${lastResult.peak} km/h</b></span></div></div>` +
          row('retry', 'Reiniciar', 'RotateCcw') +
          row('songs', 'Trocar música', 'Disc3') +
          row('home', 'Menu principal', 'House'),
        newBest ? 'Novo recorde!' : 'Deu ruim, Calixtrão!',
      )
    case 'race':
    case 'crash':
      return hud()
  }
}
function rows() {
  return [...ui.querySelectorAll<HTMLElement>('.row')]
}
function highlight(n: number) {
  const els = rows()
  if (!els.length) return
  selected = (n + els.length) % els.length
  els.forEach((el, i) => el.classList.toggle('active', i === selected))
  if (view === 'songs') {
    document.querySelector('.note span')!.innerHTML =
      'Selecione uma faixa para largar.' +
      (audio.has(selected) ? '' : '<br>Sem arquivo de áudio. Adicione em Opções.')
  }
}
// Follow the camera clock, including any wait for the browser to allow sound.
function beforeMenuTheme() {
  return (menu?.openingRemaining ?? 0) > 0.8
}
function holdOpening() {
  audio.stop(true)
  if (options.mute) return
  waiting = true
  const ask = () => document.body.classList.toggle('gate', waiting)
  void soundAllowed().then((allowed) => (allowed ? beginOpening() : ask()))
  // Loading the scene can delay the answer, but never leave the visitor without a way in.
  setTimeout(ask, 3000)
}
function beginOpening() {
  if (!waiting) return false
  waiting = false
  document.body.classList.remove('gate')
  audio.prime()
  audio.syncWind(menu!.openingRemaining, true)
  return true
}
function renderMenu(dt = 0) {
  if (waiting || document.hidden) dt = 0
  const pendingTheme = beforeMenuTheme()
  if (
    view === 'home' ||
    view === 'songs' ||
    view === 'records' ||
    (prev === 'home' && (view === 'options' || view === 'help' || view === 'files'))
  ) {
    try {
      menu?.render(options, view === 'home', dt)
    } catch (error) {
      if (!menu?.playingOpening) throw error
      console.warn('Abertura interrompida', error)
      menu.finishOpening()
      menu.render(options, true)
    }
  }
  if (pendingTheme && !beforeMenuTheme() && !document.hidden) audio.stop()
  if (ui.inert && !waiting) audio.syncWind(menu!.openingRemaining)
  if (ui.inert && !menu?.playingOpening) {
    waiting = false
    document.body.classList.remove('gate')
    ui.inert = false
    document.body.classList.remove('opening')
  }
}
function render() {
  document.body.dataset.screen = view
  if (view === 'garage') {
    // Keep the focused arrow and the live region in place across car changes.
    if (!ui.querySelector('.workshop')) ui.innerHTML = screen()
    const { name, credits } = cars[options.car]
    ui.querySelector('.choice b')!.textContent = name
    const link = ui.querySelector<HTMLAnchorElement>('.credits')!
    link.hidden = !credits
    if (credits) link.href = '/models/' + credits
    else link.removeAttribute('href')
  } else ui.innerHTML = screen()
  utility()
  highlight(selected)
  renderMenu()
}
function go(next: Screen, n = 0) {
  if (next === 'home' || next === 'songs') prev = 'home'
  if (next === 'songs' && view === 'records') streetMode = false
  if (next === 'help') helpFrom = view
  if (next === 'options' && (view === 'home' || view === 'pause')) prev = view
  if (view === 'garage') {
    workshop!.reset()
    document.body.classList.remove('loading-car', 'switching')
  }
  view = next
  selected = next === 'songs' ? options.song : n
  keys.clear()
  touches.clear()
  if (next === 'home' || next === 'songs' || next === 'garage') {
    audio.select(next === 'garage' ? garageTheme : menuTheme)
    audio.stop()
  }
  if (next === 'pause') audio.stop(true)
  render()
}
function back() {
  if (view === 'race') go('pause')
  else if (view === 'pause') act('resume')
  else if (view === 'help') go(helpFrom, helpFrom === 'options' ? 6 : 0)
  else if (view === 'files') go('options', 5)
  else if (view === 'options') go(prev, 3)
  else if (!['home', 'crash'].includes(view))
    go('home', ({ garage: 1, records: 2 } as Record<string, number>)[view] ?? 0)
}
function change(cmd: string, delta: number) {
  const cycle = (v: number, n: number) => (v + n + delta) % n
  switch (cmd) {
    case 'car':
      options.car = carOrder[cycle(carOrder.indexOf(options.car), carOrder.length)]
      break
    case 'camera':
      options.camera = cycle(options.camera, 2)
      break
    case 'quality':
      options.quality = cycle(options.quality, 3)
      break
    case 'reduced':
      options.reduced = !options.reduced
      break
    case 'music':
    case 'fx':
      options[cmd] = clamp(options[cmd] + delta * 5, 0, 100)
      break
    case 'song':
      options.song = cycle(options.song, raceSongCount)
      if (view === 'race' || view === 'pause') {
        audio.select(options.song)
        trackTime = 3
        if (view === 'race' && !audio.has(options.song))
          notify(songs[options.song] + ' • Sem arquivo de áudio')
      }
      break
    default:
      return
  }
  save()
  if (view !== 'race') render()
}
function addFile(i: number) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'audio/*'
  input.onchange = () => {
    const file = input.files?.[0]
    if (!file) return
    const check = new Audio(),
      url = URL.createObjectURL(file)
    check.onloadedmetadata = () => {
      URL.revokeObjectURL(url)
      audio.add(i, file)
      notify(songs[i] + ' • Arquivo carregado')
      if (view === 'files') render()
    }
    check.onerror = () => {
      URL.revokeObjectURL(url)
      notify('Formato de áudio não suportado')
    }
    check.src = url
  }
  input.click()
}
function loadScene(scene: 'garage' | 'race') {
  try {
    display ??= new Display()
    players ??= createPlayers()
    if (scene === 'garage') workshop ??= new Workshop(display)
    else world ??= new World(display, players)
    return true
  } catch (e) {
    console.error(e)
    notify('Não foi possível iniciar o 3D. Ative o WebGL 2 no navegador.')
    return false
  }
}
function act(cmd: string) {
  if (!cmd) return
  audio.unlock()
  if (cmd !== 'mute') audio.play('click', 0.6)
  if (cmd.startsWith('file') && cmd !== 'files') return addFile(+cmd.slice(-1))
  if (cmd.startsWith('start') || cmd === 'retry') {
    if (!loadScene('race')) return
    if (cmd !== 'retry') options.song = +cmd.slice(-1)
    save()
    race = streetMode ? new StreetRace() : new Race()
    race.model = options.car
    world!.reset()
    countdown = 3
    lag = 0
    trackTime = 5
    audio.stop()
    audio.select(options.song)
    go('race')
    return
  }
  switch (cmd) {
    case 'street':
    case 'endless':
      streetMode = cmd === 'street'
      render()
      break
    case 'mute':
      options.mute = !options.mute
      save()
      utility()
      break
    case 'full':
      ;(document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen()
      ).catch(() => notify('Tela cheia indisponível'))
      break
    case 'back':
      back()
      break
    case 'resume':
      audio.stop()
      go('race')
      break
    case 'next':
    case 'prev':
      change('song', cmd === 'next' ? 1 : -1)
      break
    case 'garage':
      if (loadScene('garage')) go('garage')
      break
    case 'home':
    case 'options':
    case 'help':
    case 'songs':
    case 'files':
    case 'pause':
    case 'records':
      go(cmd)
      break
    default:
      change(cmd.replace(/[+-]$/, ''), cmd.endsWith('-') ? -1 : 1)
  }
}
function hud() {
  const touch = (key: string, img: Icon, label: string) =>
    `<button data-key="${key}" aria-label="${label || (key === 'ArrowLeft' ? 'Virar à esquerda' : 'Virar à direita')}">${icon(img)}${label}</button>`
  return `<div id="hud">
 ${
   race instanceof StreetRace
     ? streetHud
     : `<div class="metric"><small>Pontos <span id="combo"></span></small><strong id="score"></strong><div id="dist"></div></div>
 <div class="route"><div id="zone"></div><div id="mission"></div><div class="bar"><i id="progress"></i></div></div>`
 }
 <div class="pause">${button('pause', 'Pausar', 'Pause')}</div>
 <div id="count"></div>
 <div class="instruments"><div class="speed"><strong id="speed"></strong><small>km/h</small></div>
 <div class="fuel"><small>${icon('Flame')} Nitro</small><div><i id="fuel"></i></div></div></div>
 <div id="track"></div>
 <div class="controls"><span>W</span> Acelerar <span>A D</span> Virar <span>S</span> Frear${race instanceof StreetRace ? ' / Ré' : ''} <span>Espaço</span> Drift <span>Shift</span> Nitro <span>Esc</span> Pausa</div>
 <div class="touch"><div>${touch('ArrowLeft', 'ArrowLeft', '')}${touch('ArrowRight', 'ArrowRight', '')}</div><div>${touch('Space', 'RotateCcw', 'Drift')}${touch('ShiftLeft', 'Flame', 'Nitro')}${touch('ArrowDown', 'ArrowDown', race instanceof StreetRace ? 'Freio/Ré' : 'Frear')}${touch('ArrowUp', 'ArrowUp', 'Gás')}</div></div>
 </div>`
}
function hudText(id: string, text: string) {
  const el = $(id)
  if (el.textContent !== text) el.textContent = text
}
function showHud() {
  const r = race
  hudText('speed', (r.speed < 0 ? 'R ' : '') + Math.round(Math.abs(r.speed)))
  if (r instanceof StreetRace) streetText(r, hudText)
  else {
    hudText('dist', distance(r.s))
    hudText('score', num(r.score))
    hudText('combo', r.chain > 0 ? '×' + r.combo : '')
    const index = district(r.s),
      challenge = challenges[index]
    hudText('zone', districts[index])
    hudText('mission', r.challengeWon ? '✓ Desafio completo' : challenge.label)
    $('progress').style.transform = 'scaleX(' + Math.min(r.challengeProgress / challenge.target, 1) + ')'
  }
  $('fuel').style.transform = 'scaleX(' + r.fuel / 100 + ')'
  hudText('count', countdown > 0 ? String(Math.ceil(countdown)) : '')
  hudText('track', trackTime > 0 && audio.has(options.song) ? '♫  ' + songs[options.song] : '')
  $('hud').classList.toggle('boost', r.boosting && !options.reduced)
}
function finish() {
  if (race instanceof StreetRace) {
    audio.stop(true)
    go('over')
    return
  }
  lastResult = {
    score: Math.floor(race.score),
    distance: race.s,
    passes: race.close,
    peak: Math.round(race.peak),
    combo: race.bestCombo,
    date: new Date().toLocaleDateString('pt-BR'),
  }
  newBest = !records.length || records[0].score < lastResult.score
  records = [...records, lastResult].sort((a, b) => b.score - a.score).slice(0, 5)
  save()
  audio.stop(true)
  audio.impact(race, true)
  crashTime = 0.72
  view = 'crash'
  document.body.dataset.screen = view
}
function read(): Controls {
  const has = (...codes: string[]) => codes.some((c) => keys.has(c) || [...touches.values()].includes(c))
  return {
    turn: Number(has('KeyD', 'ArrowRight')) - Number(has('KeyA', 'ArrowLeft')),
    gas: has('KeyW', 'ArrowUp'),
    brake: has('KeyS', 'ArrowDown'),
    drift: has('Space'),
    nitro: has('ShiftLeft', 'ShiftRight'),
  }
}
let last = performance.now(),
  lag = 0
function loop(now: number) {
  const dt = clamp((now - last) / 1000, 0, 0.085)
  last = now
  const status =
    view === 'garage'
      ? workshop!.prepare(players[options.car], options.quality)
      : view === 'race'
        ? players[options.car].prepare()
        : 'ready'
  const grid = view === 'race' && race instanceof StreetRace ? world!.prepareStreet(race) : 'ready'
  if (grid === 'error') {
    go('songs')
    notify('Não foi possível carregar os rivais. Tente de novo.')
    requestAnimationFrame(loop)
    return
  }
  const loading = status === 'loading' || grid === 'loading'
  document.body.classList.toggle('loading-car', loading)
  if (loading && view === 'race') {
    // Start the countdown only once the whole grid is ready.
    requestAnimationFrame(loop)
    return
  }
  if (status === 'error') {
    const fallback = carOrder.find((id) => id !== options.car && players[id].prepare() !== 'error')
    if (!fallback) {
      go('home')
      notify('Não foi possível carregar os carros. Recarregue a página para tentar de novo.')
    } else {
      notify('Falha ao carregar o ' + cars[options.car].name + '. Usando o ' + cars[fallback].name + '.')
      options.car = fallback
      if (view === 'race') race.model = fallback
      render()
    }
    requestAnimationFrame(loop)
    return
  }
  if (view === 'race') {
    const hits = race instanceof StreetRace ? race.hits : 0
    trackTime -= dt
    if (countdown > 0) countdown -= dt
    else {
      lag += dt
      const input = read()
      while (lag >= 1 / 120) {
        race.step(input, 1 / 120)
        lag -= 1 / 120
      }
    }
    if (race instanceof StreetRace && race.hits > hits) audio.impact(race)
    audio.update(race)
    showHud()
    world!.render(race, options, dt)
    if (race.crash || (race instanceof StreetRace && race.finished)) finish()
  } else if (view === 'garage') {
    const target = status === 'ready' ? players[options.car] : undefined
    document.body.classList.toggle('switching', workshop!.render(target, options, dt))
  } else if (view === 'crash') {
    world!.render(race, options, dt)
    if ((crashTime -= dt) <= 0) go('over')
  } else renderMenu(dt)
  requestAnimationFrame(loop)
}
document.addEventListener('pointermove', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('.row')
  if (el && e.pointerType === 'mouse' && rows().indexOf(el) !== selected) highlight(rows().indexOf(el))
})
document.addEventListener('click', (e) => {
  if (beginOpening() || menu?.playingOpening) return
  const el = (e.target as Element).closest<HTMLElement>('[data-action]')
  if (el && view !== 'crash') {
    const r = el.closest<HTMLElement>('.row')
    if (r) highlight(rows().indexOf(r))
    act(el.dataset.action!)
  }
})
document.addEventListener('pointerdown', (e) => {
  audio.unlock()
  const el = e.target as Element
  const key = el.closest<HTMLElement>('[data-key]')
  if (key && view === 'race') {
    key.setPointerCapture(e.pointerId)
    touches.set(e.pointerId, key.dataset.key!)
    key.classList.add('held')
  }
})
function release(e: PointerEvent) {
  touches.delete(e.pointerId)
  ;(e.target as Element).closest('[data-key]')?.classList.remove('held')
}
document.addEventListener('pointerup', release)
document.addEventListener('pointercancel', release)
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || view === 'crash') return
  audio.unlock()
  if (beginOpening() || menu?.playingOpening) {
    e.preventDefault()
    return
  }
  const k = e.code
  if (k === 'Enter' && e.target instanceof HTMLAnchorElement) return
  if (k.startsWith('Arrow') || ['Space', 'Enter', 'Escape'].includes(k)) e.preventDefault()
  if (!e.repeat && k === 'KeyF') {
    act('full')
    return
  }
  if (k === 'Escape') {
    if (!e.repeat) act('back')
    return
  }
  if (view === 'race') {
    keys.add(k)
    if (!e.repeat && k === 'KeyM') change('song', 1)
    if (!e.repeat && k === 'KeyC') change('camera', 1)
    if (!e.repeat && k === 'KeyP') go('pause')
    return
  }
  if (k === 'ArrowUp' || k === 'ArrowDown') {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    highlight(selected + (k === 'ArrowUp' ? -1 : 1))
    audio.play('click', 0.38)
  }
  const current = rows()[selected]
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    const delta = k === 'ArrowLeft' ? -1 : 1
    if (view === 'home') change('song', delta)
    else if (view === 'songs' && !e.repeat) act(delta === 1 ? 'street' : 'endless')
    else if (view === 'garage') change('car', delta)
    else if (current?.classList.contains('choice')) change(current.dataset.action!, delta)
  }
  if (!e.repeat && (k === 'Enter' || k === 'Space')) {
    const focus = document.activeElement as HTMLElement
    if (focus.matches('button:focus-visible') && focus.dataset.action) act(focus.dataset.action)
    else if (current) act(current.dataset.action!)
  }
})
document.addEventListener('keyup', (e) => keys.delete(e.code))
document.addEventListener('fullscreenchange', utility)
window.addEventListener('resize', () => {
  if (view === 'pause' || view === 'over') world?.render(race, options, 0)
  else renderMenu()
})
window.addEventListener('blur', () => {
  if (view === 'race') go('pause')
  keys.clear()
  touches.clear()
})
document.addEventListener('visibilitychange', () => {
  if (menu?.playingOpening && !waiting) audio.syncWind(menu.openingRemaining, true)
  if (document.hidden) {
    if (view === 'race') go('pause')
    audio.stop(true)
  } else if (beforeMenuTheme()) return
  else if (
    ['home', 'garage', 'records', 'songs'].includes(view) ||
    (['help', 'options', 'files'].includes(view) && prev === 'home')
  )
    audio.stop()
})
save()
try {
  menu?.startOpening(options)
  if (menu?.playingOpening) {
    ui.inert = true
    document.body.classList.add('opening')
    holdOpening()
  }
} catch (error) {
  console.warn('Abertura indisponível', error)
}
audio.select(menuTheme)
render()
last = performance.now()
requestAnimationFrame(loop)
