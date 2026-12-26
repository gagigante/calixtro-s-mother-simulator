import './style.css'
import './workshop.css'
import './drag.css'
import './street-finish.css'
import { logo, icon, illustration, type Icon } from './art'
import { Race, challenges, district, districts, clamp, neutral, type Controls } from './simulation'
import { rivals, StreetRace } from './street'
import { turnDuration } from './street-finish'
import { checkpoints } from './course'
import { clock, streetHud, streetText } from './street-hud'
import { DragRace, type Tap } from './drag'
import {
  dragHud,
  dragInstruments,
  dragRecords,
  dragResult,
  dragText,
  mapCard,
  type DragRecords,
} from './drag-hud'
import { DragWorld } from './drag-world'
import { maps } from './maps'
import { AudioDeck, garageTheme, menuTheme, raceSongCount, songs, soundAllowed } from './audio'
import { Display } from './display'
import { MenuScene } from './menu'
import { Players, preloadSkyline, World, type Look } from './world'
import { palios } from './player-cars'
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
  | 'finish'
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
  fluence: { name: 'Renault Fluence do Naldeco', owner: 'Luquinhas', credits: 'renault_fluence.txt' },
  palio: { ...palios.palio, owner: 'Calixtrão' },
  palioMordeFronha: { ...palios.palioMordeFronha, owner: 'Morde Fronha' },
  palioKayko: { ...palios.palioKayko, owner: 'Kayky' },
  argo: { name: 'Fiat Argo com avarias', owner: 'ZD', credits: 'fiat_argo.txt' },
  hb20: { name: 'Hyundai HB20 roedores', owner: 'Saulixo', credits: 'hyundai_hb20.txt' },
  golf: { name: 'VW Golf Reels', owner: 'Enzinho Rodriguinho', credits: 'vw_golf.txt' },
  creta: { name: 'Hyundai Creta da tia Carla', owner: 'Carla', credits: 'hyundai_creta.txt' },
  weekend: {
    name: 'Fiat Palio Weekend nicotinado',
    owner: 'Gerson Cigarettes',
    credits: 'palio_weekend.txt',
  },
  cruze: { name: 'GM Cruze do pmminho', owner: 'Vitin PM', credits: 'chevrolet_cruze.txt' },
  gol: { name: 'VW Gol G2 baixo', owner: 'Khenzo', credits: 'vw_gol.txt' },
} satisfies Record<Look['car'], { name: string; owner: string; credits: string | null }>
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
function topFive(results: Result[]) {
  return results.sort((a, b) => b.score - a.score).slice(0, 5)
}
let records = load<Result[]>('records', [])
// Bound oversized saves in memory. Only a new qualifying run should rewrite storage.
if (!Array.isArray(records)) records = []
else if (records.length > 5) records = topFive(records.filter((r) => Number.isFinite(r?.score)))
let recordsDirty = false
const dragTimes = load<DragRecords>('drag', {})
const audio = new AudioDeck()
function save() {
  try {
    localStorage.setItem('calix.settings', JSON.stringify(options))
    if (recordsDirty) {
      localStorage.setItem('calix.records', JSON.stringify(records))
      recordsDirty = false
    }
  } catch {
    notify('Armazenamento local indisponível')
  }
  audio.setLevels(options.mute, options.music, options.fx)
  document.body.classList.toggle('still', options.reduced)
}
const $ = (id: string) => document.getElementById(id)!
const ui = $('ui')
let sharedDisplay: Display | undefined
let menu: MenuScene | undefined
const players = new Players()
let workshop: Workshop | undefined
let garageCar = options.car
let world: World | undefined
let strip: DragWorld | undefined
function getDisplay() {
  if (!sharedDisplay) {
    sharedDisplay = new Display()
    // Warm the race background on the first successful WebGL setup, including retries.
    preloadSkyline()
  }
  return sharedDisplay
}
try {
  menu = new MenuScene(getDisplay())
} catch (error) {
  // Leave the HTML controls available even on browsers without WebGL 2.
  console.warn('Menu 3D indisponível', error)
  document.body.classList.add('flat-menu')
  if (!$('world').firstChild) $('world').append(illustration('capa'))
}
let view: Screen = 'home',
  prev: Screen = 'home',
  helpFrom: Screen = 'options'
let mode: Race['mode'] = 'endless'
const modes: Race['mode'][] = ['endless', 'street', 'drag']
let course = maps[0]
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
function panel(title: string, body: string, kicker = '', foot = '') {
  return `<div class="panel"><header>${button('back', 'Voltar', 'ArrowLeft')}<div>${kicker ? '<small>' + kicker + '</small>' : ''}<h1>${title}</h1></div></header>${body}${foot}</div><footer>${hints()}</footer>`
}
function streetResult(r: StreetRace) {
  return `<section class="panel street-results">
    <header>${button('back', 'Voltar', 'ArrowLeft')}
      <div><small>Corrida de rua · Chegada</small><h1>${r.position}º lugar</h1></div>
    </header>
    <div class="standings">
      <h2>${icon('Flag')} Classificação <b id="finished-count"></b></h2>
      <ol id="finishers" aria-label="Classificação por tempo de chegada" aria-live="polite"></ol>
    </div>
    <div class="result"><div>
      <span>Checkpoints<b>${r.gates} / ${checkpoints.length}</b></span>
      <span>Batidas<b>${r.hits}</b></span><span>Máxima<b>${Math.round(r.peak)} km/h</b></span>
    </div></div>
    <nav>${row('retry', 'Correr de novo', 'RotateCcw')}${row('songs', 'Trocar modo', 'Flag')}${row('home', 'Menu principal', 'House')}</nav>
  </section>`
}
// Preserve selection, focus and existing rows as the pack crosses the line.
function updateStandings(r: StreetRace) {
  const list = $('finishers')
  const count = list.childElementCount
  const finishers = r.finishers
  if (count === finishers.length) return
  $('finished-count').textContent = finishers.length + ' / ' + (r.bots.length + 1)
  for (const [i, d] of finishers.entries()) {
    if (i < count) continue
    const player = d instanceof StreetRace
    const model = typeof d.model === 'number' ? 'SUV' : cars[d.model].name
    list.insertAdjacentHTML(
      'beforeend',
      `<li${player ? ' class="mine"' : ''} style="--marker:${player ? '#ffe364' : d.marker}">
      <b>${i + 1}º</b><strong>${player ? 'Você' : d.name}</strong>
      <span>${model}</span><time>${clock(d.finish!)}</time></li>`,
    )
  }
}
function choice(cmd: string, label: string, value: string) {
  return `<div class="row choice" data-action="${cmd}" tabindex="0" role="group"><span>${label}</span><div>${button(cmd + '-', 'Anterior', 'ChevronLeft')}<b>${value}</b>${button(cmd + '+', 'Próximo', 'ChevronRight')}</div></div>`
}
function modeHint() {
  // The text follows the highlighted map.
  if (mode === 'drag') return (maps[selected] ?? course).about
  return mode === 'street'
    ? `${rivals.length} rivais · ${checkpoints.length} checkpoints. Use WASD ou os botões na tela.`
    : 'Desvie do trânsito. Uma batida e já era.'
}
function note() {
  const song = mode === 'drag' ? options.song : selected
  return (
    (mode === 'drag' ? 'Selecione o mapa para largar.' : 'Selecione uma faixa para largar.') +
    (audio.has(song) ? '' : '<br>Sem arquivo de áudio. Adicione em Opções.')
  )
}
let dragHelp = false
function help() {
  const keys = dragHelp
    ? [
        ['W / S', 'Acelerar / Frear'],
        ['A / D', 'Trocar de faixa'],
        ['E / Q', 'Marcha + / −'],
        ['1 a 6', 'Marcha direta'],
        ['Shift', 'Nitro'],
        ['Esc', 'Pausar'],
      ]
    : [
        ['W / S', 'Acelerar / Frear'],
        ['A / D', 'Esquerda / Direita'],
        ['Espaço + direção', 'Drift'],
        ['Shift', 'Nitro'],
        ['C / M', 'Câmera / Música'],
        ['Esc', 'Pausar'],
      ]
  const [intro, tips] = dragHelp
    ? [
        'O ícone na tela diz a hora da troca: azul é boa, verde é perfeita e vermelho é atrasada. Se piscar, o motor vai fundir.<br>Trânsito e carro quebrado são PT. Buraco, cone e galho tiram velocidade.',
        'O carro faz as curvas sozinho. Pé embaixo enche o turbo. Soltar ou trocar mal esvazia.<br>Dom Pedro: passe por baixo do meio da carreta para ganhar nitro e chegue à ponte acima de 220 km/h.<br>Touge: rápido na curva, o carro abre para a faixa de fora. Puxe para dentro ou alivie, ou caia no barranco. A segunda faixa é contramão.',
      ]
    : [
        'Na infinita, desvie do trânsito. Uma batida e já era.<br>Na rua, passe pelos 7 checkpoints em ordem. Batidas custam tempo, mas você continua na prova.',
        'Use WASD ou as setas. Na rua, segure W para acelerar e S para dar ré após parar. Alivie o gás para fechar a curva. No drift, acelere para abrir a traseira ou vire para o outro lado para alinhar. Use nitro junto com o acelerador. Na infinita, o carro acelera sozinho.',
      ]
  return `<div class="modes">
 <button data-action="guide-run" aria-pressed="${!dragHelp}">Infinita e rua</button>
 <button data-action="guide-drag" aria-pressed="${dragHelp}">Quarto de milha</button></div>
 <div class="guide">
 <p>${intro}</p>
 <section class="keys">${keys.map(([k, t]) => '<div><kbd>' + k + '</kbd>' + t + '</div>').join('')}</section>
 <p>${tips}</p></div>`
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
      </section>
      <footer>
        ${hints(true)}
        <div class="selected-car">
          <img src="/images/cars/${options.car}.webp" alt="" width="320" height="160">
          <span><small>Carro selecionado</small><strong>${cars[options.car].name}</strong></span>
        </div>
      </footer>`
    case 'songs':
      return panel(
        mode === 'drag' ? 'Modo e mapa' : 'Modo e música',
        `<div class="modes">
          <button data-action="endless" aria-pressed="${mode === 'endless'}">Infinita</button>
          <button data-action="street" aria-pressed="${mode === 'street'}">Corrida de rua</button>
          <button data-action="drag" aria-pressed="${mode === 'drag'}">Quarto de milha</button>
        </div><p class="rules">${modeHint()}</p>` +
          (mode === 'drag'
            ? maps
                .map(
                  (m, i) =>
                    `<button class="row map" data-action="map${i}">${mapCard(m, dragTimes[m.id]?.[0])}</button>`,
                )
                .join('') + choice('song', 'Música', songs[options.song])
            : songs
                .slice(0, raceSongCount)
                .map((s, i) => row('start' + i, s, 'Disc3'))
                .join('')),
        'Escolha a corrida',
        `<div class="note">${icon('Flag')}<span>${note()}</span></div><button class="link" data-action="help">${icon('Gamepad2')} Como jogar</button>`,
      )
    case 'garage':
      return `<section class="workshop">
          <header>${button('back', 'Voltar', 'ArrowLeft')}<h1>${garageTitle}</h1></header>
          <div class="row choice" data-action="car" role="group" aria-label="Escolher carro">
            ${button('car-', 'Carro anterior', 'ChevronLeft')}
            <span class="car-label" aria-live="polite" aria-atomic="true">
              <b></b><span class="car-owner"></span>
            </span>
            ${button('car+', 'Próximo carro', 'ChevronRight')}
          </div>
          <button class="row select-car" data-action="select-car">${icon('Check')}Selecionar carro</button>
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
        dragRecords(dragTimes) +
          (records.length
            ? (Object.keys(dragTimes).length ? '<h2>Infinita</h2>' : '') +
              `<div class="board">${records.map((r, i) => '<div><b>0' + (i + 1) + '</b><small>' + r.date + '</small><span>' + distance(r.distance) + '</span><strong>' + num(r.score) + ' pts</strong></div>').join('')}</div>`
            : Object.keys(dragTimes).length
              ? ''
              : '<div class="empty">' +
                icon('Trophy') +
                '<p>Nenhuma corrida registrada.<br>Marque seus primeiros pontos na pista.</p></div>'),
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
          : race instanceof DragRace
            ? race.map.name + ' · ' + race.position + 'º · ' + clock(race.time)
            : districts[district(race.s)] + ' • ' + distance(race.s),
      )
    case 'over':
      if (race instanceof DragRace) {
        const { title, body, kicker } = dragResult(race)
        return panel(
          title,
          body +
            row('retry', 'Correr de novo', 'RotateCcw') +
            row('songs', 'Trocar modo ou mapa', 'Flag') +
            row('home', 'Menu principal', 'House'),
          newBest ? 'Novo recorde!' : kicker,
        )
      }
      if (race instanceof StreetRace) return streetResult(race)
      return panel(
        'Fim de corrida',
        `<div class="result"><strong>${num(lastResult.score)} <small>pts</small></strong><div><span>Distância<b>${distance(lastResult.distance)}</b></span><span>Raspões<b>${lastResult.passes}</b></span><span>Desafios<b>${race.wins}</b></span><span>Máxima<b>${lastResult.peak} km/h</b></span></div></div>` +
          row('retry', 'Reiniciar', 'RotateCcw') +
          row('songs', 'Trocar música', 'Disc3') +
          row('home', 'Menu principal', 'House'),
        newBest ? 'Novo recorde!' : 'Deu ruim, Calixtrão!',
      )
    case 'finish':
      return `<div class="finish-place"><strong>${(race as StreetRace).position}º lugar</strong><span>${clock(race.time)}</span></div>`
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
    document.querySelector('.note span')!.innerHTML = note()
    document.querySelector('.rules')!.textContent = modeHint()
  }
}
// Follow the camera clock, including any wait for the browser to allow sound.
function beforeMenuTheme() {
  return (menu?.openingRemaining ?? 0) > 0.8
}
function holdOpening() {
  audio.stop(true)
  if (options.mute) return
  audio.waitForGesture()
  waiting = true
  // The street signs can finish loading after the first, stationary frame.
  void document.fonts.ready.then(() => {
    if (waiting) renderMenu()
  })
  const ask = () => document.body.classList.toggle('gate', waiting)
  void soundAllowed().then((allowed) => (allowed ? beginOpening() : ask()))
  // Loading the scene can delay the answer, but never leave the visitor without a way in.
  setTimeout(ask, 3000)
}
function releaseGate() {
  if (!waiting) return false
  waiting = false
  document.body.classList.remove('gate')
  startLoop()
  return true
}
function beginOpening() {
  if (!releaseGate()) return false
  audio.prime()
  audio.syncWind(menu!.openingRemaining, true)
  return true
}
function renderMenu(dt = 0) {
  if (waiting || document.hidden) dt = 0
  const pendingTheme = beforeMenuTheme()
  let moving = false
  if (
    view === 'home' ||
    view === 'songs' ||
    view === 'records' ||
    (prev === 'home' && (view === 'options' || view === 'help' || view === 'files'))
  ) {
    try {
      moving = menu?.render(options, view === 'home', dt) ?? false
    } catch (error) {
      if (!menu?.playingOpening) throw error
      console.warn('Abertura interrompida', error)
      menu.finishOpening()
      moving = menu.render(options, true)
    }
  }
  if (pendingTheme && !beforeMenuTheme() && !document.hidden) audio.stop()
  if (ui.inert && !waiting) audio.syncWind(menu!.openingRemaining)
  if (ui.inert && !menu?.playingOpening) {
    // A failed opening can also release the gate during a forced draw.
    releaseGate()
    ui.inert = false
    document.body.classList.remove('opening')
  }
  return moving
}
function render() {
  document.body.dataset.screen = view
  document.body.dataset.mode = race.mode
  document.body.classList.toggle('epilogue', epilogue())
  if (view === 'garage') {
    // Keep the focused arrow and the live region in place across car changes.
    if (!ui.querySelector('.workshop')) ui.innerHTML = screen()
    const { name, owner, credits } = cars[garageCar]
    ui.querySelector('.car-label b')!.textContent = name
    ui.querySelector('.car-owner')!.textContent = owner
    const link = ui.querySelector<HTMLAnchorElement>('.credits')!
    link.hidden = !credits
    if (credits) link.href = '/models/' + credits
    else link.removeAttribute('href')
  } else ui.innerHTML = screen()
  if (view === 'over' && race instanceof StreetRace) updateStandings(race)
  utility()
  highlight(selected)
  if (renderMenu() || view === 'garage' || view === 'race') startLoop()
}
function go(next: Screen, n = 0) {
  if (next === 'home' || next === 'songs') prev = 'home'
  if (next === 'garage') garageCar = options.car
  if (next === 'songs' && view === 'records') mode = 'endless'
  if (next === 'help') {
    helpFrom = view
    dragHelp = mode === 'drag'
  }
  if (next === 'options' && (view === 'home' || view === 'pause')) prev = view
  if (view === 'garage') {
    workshop!.reset()
    document.body.classList.remove('loading-car', 'switching')
  }
  view = next
  selected = next === 'songs' && mode !== 'drag' ? options.song : n
  keys.clear()
  touches.clear()
  if (
    next === 'home' ||
    next === 'songs' ||
    next === 'garage' ||
    (next === 'over' && race instanceof StreetRace)
  ) {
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
  else if (!['home', 'crash', 'finish'].includes(view))
    go('home', ({ garage: 1, records: 2 } as Record<string, number>)[view] ?? 0)
}
function change(cmd: string, delta: number, repeat = false) {
  const cycle = (v: number, n: number) => (v + n + delta) % n
  switch (cmd) {
    case 'car':
      workshop!.setRepeating(repeat)
      garageCar = carOrder[cycle(carOrder.indexOf(garageCar), carOrder.length)]
      return render()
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
    case 'fx': {
      const level = clamp(options[cmd] + delta * 5, 0, 100)
      if (level === options[cmd]) return
      options[cmd] = level
      break
    }
    case 'song':
      options.song = cycle(options.song, raceSongCount)
      if (view === 'race' || view === 'pause') {
        audio.chooseSong(options.song)
        trackTime = 3
        if (view === 'race' && !audio.has(options.song))
          notify(songs[options.song] + ' • Sem arquivo de áudio')
      }
      break
    default:
      return
  }
  save()
  if (view === 'race') return
  if (cmd === 'song' || cmd === 'music' || cmd === 'fx') {
    // Keep the focused control and the current 3D frame when only the label changes.
    const selector = `.choice[data-action="${cmd}"] b`
    ui.querySelector(selector)!.textContent = cmd === 'song' ? songs[options.song] : options[cmd] + '%'
    if (view === 'songs') highlight(selected)
  } else render()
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
    const display = getDisplay()
    if (scene === 'garage') workshop ??= new Workshop(display)
    else if (mode === 'drag') strip ??= new DragWorld(display, players)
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
  const chosen = cmd.startsWith('map') ? maps[+cmd.slice(3)] : undefined
  if (cmd.startsWith('start') || chosen || cmd === 'retry') {
    if (!loadScene('race')) return
    if (chosen) course = chosen
    else if (cmd !== 'retry') options.song = +cmd.slice(-1)
    save()
    race = mode === 'drag' ? new DragRace(course) : mode === 'street' ? new StreetRace() : new Race()
    race.model = options.car
    if (mode === 'drag') audio.prepareDrag()
    else world!.reset()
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
    case 'drag':
      if ((mode === 'drag') !== (cmd === 'drag')) selected = cmd === 'drag' ? 0 : options.song
      mode = cmd
      render()
      break
    case 'guide-run':
    case 'guide-drag':
      dragHelp = cmd === 'guide-drag'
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
    case 'select-car':
      options.car = garageCar
      save()
      go('home')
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
  const drag = race instanceof DragRace
  return `<div id="hud">
 ${
   race instanceof DragRace
     ? dragHud(race)
     : race instanceof StreetRace
       ? streetHud
       : `<div class="metric"><small>Pontos <span id="combo"></span></small><strong id="score"></strong><div id="dist"></div></div>
 <div class="route"><div id="zone"></div><div id="mission"></div><div class="bar"><i id="progress"></i></div></div>`
 }
 <div class="pause">${button('pause', 'Pausar', 'Pause')}</div>
 <div id="count"></div>
 <div class="instruments">${
   drag
     ? dragInstruments
     : `<div class="speed"><strong id="speed"></strong><small>km/h</small></div>
 <div class="fuel"><small>${icon('Flame')} Nitro</small><div><i id="fuel"></i></div></div>`
 }</div>
 <div id="track"></div>
 ${drag ? `<div class="controls"><span>W S</span> Acelerar / Frear <span>A D</span> Faixa <span>E Q</span> Marcha + / − <span>1 a 6</span> Marcha direta <span>Shift</span> Nitro</div>` : race instanceof StreetRace ? `<div class="controls"><span>W</span> Acelerar <span>A D</span> Virar <span>S</span> Frear / Ré <span>Espaço</span> Drift <span>Shift</span> Nitro <span>Esc</span> Pausa</div>` : `<div class="controls"><span role="img" aria-label="Setas esquerda e direita">${icon('ArrowLeft')} ${icon('ArrowRight')}</span> Virar <span role="img" aria-label="Setas para cima e para baixo">${icon('ArrowUp')} ${icon('ArrowDown')}</span> Acelerar / Frear <span>Espaço</span> Drift <span>Shift</span> Nitro <span>Esc</span> Pausa</div>`}
 ${
   drag
     ? `<div class="touch drag"><div>${touch('KeyQ', 'ArrowDown', 'Reduzir')}${touch('KeyE', 'ArrowUp', 'Subir')}${touch('ArrowLeft', 'ArrowLeft', '')}${touch('ArrowRight', 'ArrowRight', '')}</div><div>${touch('ShiftLeft', 'Flame', 'Nitro')}${touch('ArrowUp', 'Gauge', 'Gás')}${touch('ArrowDown', 'ArrowDown', 'Frear')}</div></div>`
     : `<div class="touch"><div>${touch('ArrowLeft', 'ArrowLeft', '')}${touch('ArrowRight', 'ArrowRight', '')}</div><div>${touch('Space', 'RotateCcw', 'Drift')}${touch('ShiftLeft', 'Flame', 'Nitro')}${touch('ArrowDown', 'ArrowDown', race instanceof StreetRace ? 'Freio/Ré' : 'Frear')}${touch('ArrowUp', 'ArrowUp', 'Gás')}</div></div>`
 }
 </div>`
}
function hudText(id: string, text: string, symbol?: Icon) {
  const el = $(id)
  if (el.textContent === text) return
  el.textContent = text
  if (text && symbol) el.insertAdjacentHTML('afterbegin', icon(symbol))
}
function showHud() {
  const r = race
  hudText('speed', (r.speed < 0 ? 'R ' : '') + Math.round(Math.abs(r.speed)))
  if (r instanceof DragRace) dragText(r, hudText, countdown)
  else if (r instanceof StreetRace) streetText(r, hudText)
  else {
    hudText('dist', distance(r.s))
    hudText('score', num(r.score))
    hudText('combo', r.chain > 0 ? '×' + r.combo : '')
    const index = district(r.s),
      challenge = challenges[index]
    hudText('zone', districts[index])
    hudText(
      'mission',
      r.challengeWon ? 'Desafio completo' : challenge.label,
      r.challengeWon ? 'Check' : undefined,
    )
    $('progress').style.transform = 'scaleX(' + Math.min(r.challengeProgress / challenge.target, 1) + ')'
  }
  if (!(r instanceof DragRace)) $('fuel').style.transform = 'scaleX(' + r.fuel / 100 + ')'
  hudText('count', countdown > 0 ? String(Math.ceil(countdown)) : '')
  hudText('track', trackTime > 0 && audio.has(options.song) ? songs[options.song] : '', 'Music2')
  $('hud').classList.toggle('boost', r.boosting && !options.reduced)
}
function finish() {
  if (race instanceof DragRace) {
    race.settle()
    newBest = false
    if (race.finish !== undefined) {
      const list = Array.isArray(dragTimes[race.map.id]) ? dragTimes[race.map.id] : []
      newBest = !list.length || race.finish < list[0].time
      list.push({
        time: race.finish,
        split: race.split ?? 0,
        peak: Math.round(race.peak),
        place: race.position,
        date: new Date().toLocaleDateString('pt-BR'),
      })
      dragTimes[race.map.id] = list.sort((a, b) => a.time - b.time).slice(0, 5)
      try {
        localStorage.setItem('calix.drag', JSON.stringify(dragTimes))
      } catch {
        notify('Armazenamento local indisponível')
      }
    }
    audio.stop(true)
    go('over')
    return
  }
  if (race instanceof StreetRace) {
    go(options.reduced ? 'over' : 'finish')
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
  records = topFive([...records, lastResult])
  recordsDirty ||= records.includes(lastResult)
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
// Lanes and gears act once per press. The pedals are read while they are held.
const taps: Record<string, Tap> = {
  KeyE: 'up',
  KeyQ: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
}
for (let gear = 1; gear <= 6; gear++) taps['Digit' + gear] = taps['Numpad' + gear] = gear
function tap(code: string) {
  if (race instanceof DragRace && countdown <= 0 && code in taps) race.tap(taps[code])
}
// A lost quarter mile ends with the car being collected.
const epilogue = () => view === 'over' && race instanceof DragRace
function draw(dt: number) {
  if (epilogue()) return strip!.epilogue(race as DragRace, options, dt)
  if (race instanceof DragRace) strip!.render(race, options, dt)
  else world?.render(race, options, dt)
}
let running = false
// A screen change can happen inside a frame. Start only one loop and exclude time spent idle.
function startLoop() {
  if (running || waiting || document.hidden) return
  running = true
  last = performance.now()
  requestAnimationFrame(loop)
}
let last = performance.now(),
  lag = 0
function advanceRace(dt: number, input: Controls) {
  lag += dt
  while (lag >= 1 / 120) {
    race.step(input, 1 / 120)
    lag -= 1 / 120
  }
}
function prepareCar(id: Look['car'], garage?: Workshop) {
  const player = players.get(id)
  if (!player) return 'error'
  return garage ? garage.prepare(player, options.quality) : player.prepare()
}
function loop(now: number) {
  if (document.hidden) {
    running = false
    return
  }
  const dt = clamp((now - last) / 1000, 0, 0.085)
  last = now
  const status =
    view === 'garage'
      ? prepareCar(garageCar, workshop)
      : view === 'race'
        ? prepareCar(options.car)
        : 'ready'
  const grid =
    view !== 'race'
      ? 'ready'
      : race instanceof StreetRace
        ? world!.prepareStreet(race)
        : race instanceof DragRace
          ? strip!.prepare(race)
          : 'ready'
  if (grid === 'error') {
    document.body.classList.remove('loading-car')
    go('songs')
    notify('Não foi possível carregar os rivais. Tente de novo.')
    requestAnimationFrame(loop)
    return
  }
  const fetching = status instanceof EventTarget
  document.body.classList.toggle(
    'loading-car',
    fetching || status === 'loading' || grid instanceof EventTarget,
  )
  // A stable listener is registered only once even if a garage animation is still running.
  if (fetching) status.addEventListener('settled', startLoop, { once: true })
  if (grid instanceof EventTarget) grid.addEventListener('settled', startLoop, { once: true })
  if (view === 'race' && (fetching || grid instanceof EventTarget)) {
    // Wait for the whole grid before advancing the countdown or starting the engine.
    running = false
    return
  }
  if (status === 'error') {
    const failed = view === 'garage' ? garageCar : options.car
    const fallback = carOrder.find((id) => id !== failed && prepareCar(id) !== 'error')
    if (!fallback) {
      go('home')
      notify('Não foi possível carregar os carros. Recarregue a página para tentar de novo.')
    } else {
      notify('Falha ao carregar o ' + cars[failed].name + '. Usando o ' + cars[fallback].name + '.')
      if (view === 'garage') garageCar = fallback
      else {
        options.car = fallback
        race.model = fallback
      }
      render()
    }
    requestAnimationFrame(loop)
    return
  }
  if (view === 'race') {
    const previousImpact = race.impact
    trackTime -= dt
    if (countdown > 0) {
      countdown -= dt
      if (race instanceof DragRace) race.rev(read().gas, dt)
    } else {
      // Stretch the jump over the bridge, unless motion is reduced.
      const slow = race instanceof DragRace && race.airborne && !race.out && !options.reduced
      advanceRace(slow ? dt * 0.45 : dt, read())
    }
    if (race instanceof StreetRace && race.impact && race.impact !== previousImpact) audio.impact(race)
    if (race instanceof DragRace) audio.drag(race)
    audio.update(race)
    showHud()
    draw(dt)
    if (
      race.crash ||
      (race instanceof StreetRace && race.finished) ||
      (race instanceof DragRace && race.over)
    )
      finish()
  } else if ((view === 'finish' || view === 'over') && race instanceof StreetRace) {
    const previousImpact = race.impact
    advanceRace(dt, neutral)
    if (race.impact && race.impact !== previousImpact) audio.impact(race)
    if (view === 'finish') {
      if (race.finishAge >= turnDuration) go('over')
      else audio.update(race)
    } else updateStandings(race)
    draw(dt)
    running = !options.reduced || !race.settled
  } else if (view === 'garage') {
    const target = status === 'ready' ? players.get(garageCar) : undefined
    document.body.classList.toggle('switching', workshop!.render(target, options, dt))
    // Workshop preparation can need another frame, but the network wakes us itself.
    running = status === 'loading' || document.body.classList.contains('switching')
  } else if (view === 'crash') {
    draw(dt)
    if ((crashTime -= dt) <= 0) go('over')
  } else if (epilogue()) {
    draw(dt)
    running = !options.reduced
  } else running = renderMenu(dt)
  if (running) requestAnimationFrame(loop)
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
    tap(key.dataset.key!)
  }
})
function release(e: PointerEvent) {
  touches.delete(e.pointerId)
  ;(e.target as Element).closest('[data-key]')?.classList.remove('held')
}
document.addEventListener('pointerup', release)
document.addEventListener('pointercancel', release)
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || view === 'crash' || view === 'finish') return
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
    if (!e.repeat) tap(k)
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
    if (view === 'songs' && !current?.classList.contains('choice')) {
      const next = modes[clamp(modes.indexOf(mode) + delta, 0, modes.length - 1)]
      if (!e.repeat && next !== mode) act(next)
    } else if (view === 'garage') change('car', delta, e.repeat)
    else if (current?.classList.contains('choice')) change(current.dataset.action!, delta)
  }
  if (!e.repeat && (k === 'Enter' || k === 'Space')) {
    const focus = document.activeElement as HTMLElement
    if (focus.matches('button:focus-visible') && focus.dataset.action) act(focus.dataset.action)
    else if (view === 'garage') act('select-car')
    else if (current) act(current.dataset.action!)
  }
})
document.addEventListener('keyup', (e) => {
  keys.delete(e.code)
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') workshop?.setRepeating(false)
})
document.addEventListener('fullscreenchange', utility)
window.addEventListener('resize', () => {
  if (view === 'pause' || view === 'over') draw(0)
  else if (view === 'garage') startLoop()
  else renderMenu()
})
window.addEventListener('blur', () => {
  workshop?.setRepeating(false)
  if (view === 'race') go('pause')
  keys.clear()
  touches.clear()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) startLoop()
  if (menu?.playingOpening && !waiting) audio.syncWind(menu.openingRemaining, true)
  if (document.hidden) {
    if (view === 'race') go('pause')
    audio.stop(true)
  } else if (beforeMenuTheme()) return
  else if (
    ['home', 'garage', 'records', 'songs', 'finish'].includes(view) ||
    (view === 'over' && race instanceof StreetRace) ||
    (['help', 'options', 'files'].includes(view) && prev === 'home')
  )
    audio.stop()
})
save()
try {
  menu?.startOpening(options)
  if (menu?.playingOpening) {
    audio.prepareOpening()
    ui.inert = true
    document.body.classList.add('opening')
    holdOpening()
  }
} catch (error) {
  console.warn('Abertura indisponível', error)
}
audio.select(menuTheme)
render()
