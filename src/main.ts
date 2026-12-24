import './style.css'
import { logo, icon, type Icon } from './art'
import { Race, challenges, district, districts, clamp, type Controls } from './simulation'
import { AudioDeck, songs } from './audio'
import { Display } from './display'
import { MenuScene } from './menu'
import { sendScore, topScores, type Entry } from './scores'
import { World, type Look } from './world'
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
  | 'sign'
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
  fluence: { name: 'Renault Fluence', edition: '2010 • Sedã', credits: 'renault_fluence.txt' },
  palio: { name: 'Fiat Palio Fire', edition: '2008 • 5P Celebration', credits: null },
  argo: { name: 'Fiat Argo', edition: 'HGT • Hatch', credits: 'fiat_argo.txt' },
  hb20: { name: 'Hyundai HB20', edition: '2015 • Hatch', credits: 'hyundai_hb20.txt' },
} satisfies Record<Look['car'], { name: string; edition: string; credits: string | null }>
const carOrder = Object.keys(cars) as Look['car'][]
const garageAngle = -2.32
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
let player = String(load('player', ''))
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
let race = new Race(),
  world: World | null = null,
  selected = 0,
  rotation = garageAngle
let countdown = 0,
  crashTime = 0,
  lastResult: Result,
  newBest = false,
  trackTime = 0
let keys = new Set<string>(),
  touches = new Map<number, string>()
let typed = '',
  keepName = !!player,
  sending = false,
  place = 0,
  ownScore = 0
let globalBoard = true,
  top: Entry[] | 'loading' | 'error' = 'loading'
let message = 0
const format = new Intl.NumberFormat('pt-BR')
const num = (n: number) => format.format(Math.floor(n))
const distance = (n: number) =>
  n >= 1000 ? (n / 1000).toFixed(2).replace('.', ',') + ' km' : num(n) + ' m'
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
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
function help() {
  return `<div class="guide">
 <p>O Calixtrão tá esperando. A mãe dele tá sem freio.<br>Desvie do trânsito. Uma batida e já era.</p>
 ${[
   ['A / D', 'Virar'],
   ['W / S', 'Acelerar / Frear'],
   ['Espaço + direção', 'Drift'],
   ['Shift', 'Nitro'],
   ['C / M', 'Câmera / Música'],
   ['Esc', 'Pausar'],
 ]
   .map(([k, t]) => '<div><kbd>' + k + '</kbd>' + t + '</div>')
   .join('')}
 <p>Também vale usar as setas. O carro acelera sozinho. Cumpra o desafio de cada trecho para ganhar pontos e nitro. Pegue vácuo, faça drift ou passe de raspão para encher o nitro. Emende raspões em até 4,5 s para multiplicar os pontos até 8×.</p></div>`
}
function empty(text: string) {
  return `<div class="empty">${icon('Trophy')}<p>${text}</p></div>`
}
function globalScores() {
  if (top === 'loading') return empty('Carregando o placar…')
  if (top === 'error') return empty('Placar global indisponível.<br>Tente de novo daqui a pouco.')
  if (!top.length) return empty('Ninguém registrou pontos ainda.<br>O primeiro lugar está livre.')
  return `<div class="board global">${top
    .map(
      (r, i) =>
        `<div${r.id === ownScore ? ' class="own"' : ''}><b>${String(i + 1).padStart(2, '0')}</b><em>${escapeHtml(r.name)}</em><span>${distance(r.distance)}</span><strong>${num(r.score)} pts</strong></div>`,
    )
    .join('')}</div>`
}
function localScores() {
  if (!records.length)
    return empty('Nenhuma corrida registrada.<br>Marque seus primeiros pontos na pista.')
  return `<div class="board">${records.map((r, i) => '<div><b>0' + (i + 1) + '</b><small>' + r.date + '</small><span>' + distance(r.distance) + '</span><strong>' + num(r.score) + ' pts</strong></div>').join('')}</div>`
}
function screen() {
  const model = cars[options.car]
  switch (view) {
    case 'home':
      return `<section class="home">${logo}
        <nav aria-label="Menu principal">
          <button class="row" data-action="songs">Iniciar corrida</button>
          <button class="row" data-action="garage">Garagem</button>
          <button class="row" data-action="records">Recordes</button>
          <button class="row" data-action="options">Opções</button>
        </nav>
      </section><footer>${hints(true)}${radio()}</footer>`
    case 'songs':
      return panel(
        'Escolha a música',
        songs
          .slice(0, 4)
          .map((s, i) => row('start' + i, s, 'Disc3'))
          .join(''),
        'Corrida infinita',
        `<div class="note">${icon('Flag')}<span>Selecione uma faixa para largar.${audio.has(selected) ? '' : '<br>Sem arquivo de áudio. Adicione em Opções.'}</span></div><button class="link" data-action="help">${icon('Gamepad2')} Como jogar</button>`,
      )
    case 'garage':
      return panel(
        'Garagem',
        choice('car', 'Carro', model.name) + row('songs', 'Iniciar corrida', 'Flag'),
        model.edition,
        `<p class="sub">Arraste o carro para girar${model.credits ? ` · <a href="/models/${model.credits}" target="_blank" rel="noopener">Créditos 3D</a>` : ''}</p>`,
      )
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
        choice('board', 'Placar', globalBoard ? 'Global' : 'Meu') +
          (globalBoard ? globalScores() : localScores()),
        globalBoard ? 'Dez melhores do mundo' : 'Suas melhores corridas',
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
        districts[district(race.s)] + ' • ' + distance(race.s),
      )
    case 'sign':
      return panel(
        'Registrar pontos',
        `<div class="sign"><strong>${num(lastResult.score)} <small>pts</small></strong><input id="name" maxlength="16" value="${escapeHtml(typed)}" placeholder="Seu nome" aria-label="Seu nome" autocomplete="nickname" autocapitalize="words" spellcheck="false" enterkeyhint="done"></div>` +
          row('register', sending ? 'Enviando…' : 'Registrar', 'Trophy') +
          row('keep', 'Manter nome salvo', 'Check', keepName ? 'Sim' : 'Não') +
          row('skip', 'Pular', 'ChevronRight'),
        newBest ? 'Novo recorde!' : 'Placar global',
      )
    case 'over':
      return panel(
        'Fim de corrida',
        `<div class="result"><strong>${num(lastResult.score)} <small>pts</small></strong><div><span>Distância<b>${distance(lastResult.distance)}</b></span><span>Raspões<b>${lastResult.passes}</b></span><span>Desafios<b>${race.wins}</b></span><span>Máxima<b>${lastResult.peak} km/h</b></span></div></div>` +
          row('retry', 'Reiniciar', 'RotateCcw') +
          row('songs', 'Trocar música', 'Disc3') +
          row('home', 'Menu principal', 'House'),
        place ? `${num(place)}º no placar global` : newBest ? 'Novo recorde!' : 'Deu ruim, Calixtrão!',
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
function renderMenu(dt = 0) {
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
  if (ui.inert && !menu?.playingOpening) {
    ui.inert = false
    document.body.classList.remove('opening')
  }
}
function render() {
  document.body.dataset.screen = view
  ui.innerHTML = screen()
  utility()
  highlight(selected)
  renderMenu()
}
function go(next: Screen, n = 0) {
  if (next === 'home' || next === 'songs') prev = 'home'
  if (next === 'help') helpFrom = view
  if (next === 'options' && (view === 'home' || view === 'pause')) prev = view
  view = next
  selected = next === 'songs' ? options.song : n
  keys.clear()
  touches.clear()
  if (next === 'home' || next === 'songs') {
    audio.select(4)
    audio.stop()
  }
  if (next === 'pause') audio.stop(true)
  if (next === 'garage') {
    rotation = garageAngle
    world!.enterGarage()
  }
  render()
  if (next === 'records') void loadBoard()
  if (next === 'sign' && !typed && matchMedia('(pointer: fine)').matches) $('name').focus()
}
async function loadBoard() {
  try {
    top = await topScores()
  } catch {
    top = 'error'
  }
  if (view === 'records') render()
}
function savePlayer() {
  player = keepName ? typed.trim() : ''
  try {
    if (player) localStorage.setItem('calix.player', JSON.stringify(player))
    else localStorage.removeItem('calix.player')
  } catch {
    notify('Armazenamento local indisponível')
  }
}
async function register() {
  if (sending) return
  const name = typed.trim()
  if (!name) {
    notify('Digite seu nome')
    $('name').focus()
    return
  }
  const sent = race
  sending = true
  savePlayer()
  render()
  try {
    const { score, distance, passes } = lastResult
    const { id, rank } = await sendScore({ name, score, distance: Math.floor(distance), passes })
    ownScore = id
    if (race === sent) place = rank
  } catch (error) {
    const messages: Record<string, string> = {
      name: 'Use letras ou números no nome',
      result: 'O placar recusou esta pontuação',
      limit: 'Muitos envios seguidos. Espere um minuto.',
    }
    if (race === sent)
      notify(messages[(error as Error).message] ?? 'Não foi possível registrar. Tente de novo.')
  }
  sending = false
  if (race !== sent) return
  if (view === 'sign' && place) go('over')
  else if (view === 'sign' || view === 'over') render()
}
function back() {
  if (view === 'race') go('pause')
  else if (view === 'pause') act('resume')
  else if (view === 'help') go(helpFrom, helpFrom === 'options' ? 6 : 0)
  else if (view === 'files') go('options', 5)
  else if (view === 'options') go(prev, 3)
  else if (view === 'sign') go('over')
  else if (!['home', 'crash'].includes(view))
    go('home', ({ garage: 1, records: 2 } as Record<string, number>)[view] ?? 0)
}
function change(cmd: string, delta: number) {
  const cycle = (v: number, n: number) => (v + n + delta) % n
  switch (cmd) {
    case 'car':
      options.car = carOrder[cycle(carOrder.indexOf(options.car), carOrder.length)]
      rotation = garageAngle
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
    case 'board':
      globalBoard = !globalBoard
      break
    case 'music':
    case 'fx':
      options[cmd] = clamp(options[cmd] + delta * 5, 0, 100)
      break
    case 'song':
      options.song = cycle(options.song, 4)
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
function loadWorld() {
  try {
    display ??= new Display()
    world ??= new World(display)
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
    if (!loadWorld()) return
    if (cmd !== 'retry') options.song = +cmd.slice(-1)
    save()
    race = new Race()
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
      if (loadWorld()) go('garage')
      break
    case 'register':
      void register()
      break
    case 'keep':
      keepName = !keepName
      if (!keepName) savePlayer()
      render()
      break
    case 'skip':
      go('over')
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
 <div class="metric"><small>Pontos</small><strong id="score"></strong><div id="dist"></div></div>
 <div class="route"><div id="zone"></div><div id="mission"></div><div class="bar"><i id="progress"></i></div></div>
 <div class="pause">${button('pause', 'Pausar', 'Pause')}</div>
 <div id="combo"></div><div id="cue"></div><div id="count"></div>
 <div class="instruments"><div class="speed"><strong id="speed"></strong><small>km/h</small></div>
 <div class="fuel"><small>${icon('Flame')} Nitro</small><div><i id="fuel"></i></div></div></div>
 <div id="track"></div>
 <div class="controls"><span>← →</span> Virar <span>↑ ↓</span> Acelerar / Frear <span>Espaço</span> Drift <span>Shift</span> Nitro <span>Esc</span> Pausa</div>
 <div class="touch"><div>${touch('ArrowLeft', 'ArrowLeft', '')}${touch('ArrowRight', 'ArrowRight', '')}</div><div>${touch('Space', 'RotateCcw', 'Drift')}${touch('ShiftLeft', 'Flame', 'Nitro')}${touch('ArrowDown', 'ArrowDown', 'Frear')}${touch('ArrowUp', 'ArrowUp', 'Gás')}</div></div>
 </div>`
}
function hudText(id: string, text: string) {
  const el = $(id)
  if (el.textContent !== text) el.textContent = text
}
function showHud() {
  const r = race
  hudText('speed', String(Math.round(r.speed)))
  hudText('dist', distance(r.s))
  hudText('score', num(r.score))
  const index = district(r.s),
    challenge = challenges[index]
  hudText('zone', districts[index])
  hudText('mission', r.challengeWon ? '✓ Desafio completo' : challenge.label)
  $('progress').style.transform = 'scaleX(' + Math.min(r.challengeProgress / challenge.target, 1) + ')'

  $('fuel').style.transform = 'scaleX(' + r.fuel / 100 + ')'
  hudText('combo', r.chain > 0 ? '×' + r.combo : '')
  hudText(
    'cue',
    r.scrape
      ? 'Na mureta!'
      : r.cue
        ? r.cue.text + ' ' + r.cue.value
        : r.boosting
          ? 'Nitro!'
          : r.drifting
            ? 'Drift'
            : r.slip
              ? 'Vácuo + nitro'
              : '',
  )
  hudText('count', countdown > 0 ? String(Math.ceil(countdown)) : r.time < 0.7 ? 'Vai!' : '')
  hudText('track', trackTime > 0 && audio.has(options.song) ? '♫  ' + songs[options.song] : '')
  $('hud').classList.toggle('boost', r.boosting && !options.reduced)
}
function finish() {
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
  typed = player
  place = 0
  audio.stop(true)
  audio.play('crash')
  crashTime = 0.72
  view = 'crash'
  document.body.dataset.screen = view
}
function read(): Controls {
  const has = (...codes: string[]) => codes.some((c) => keys.has(c) || [...touches.values()].includes(c))
  return {
    turn: Number(has('ArrowRight', 'KeyD')) - Number(has('ArrowLeft', 'KeyA')),
    gas: has('KeyW', 'ArrowUp'),
    brake: has('KeyS', 'ArrowDown'),
    drift: has('Space'),
    nitro: has('ShiftLeft', 'ShiftRight'),
  }
}
let last = performance.now(),
  lag = 0,
  drag: number | undefined
function loop(now: number) {
  const dt = clamp((now - last) / 1000, 0, 0.085)
  last = now
  const status = view === 'race' || view === 'garage' ? world!.prepare(options.car) : 'ready'
  document.body.classList.toggle('loading-car', status === 'loading')
  if (status === 'loading') {
    // Wait for the selected car before advancing the countdown or starting the engine.
    requestAnimationFrame(loop)
    return
  }
  if (status === 'error') {
    const fallback = carOrder.find((id) => id !== options.car && world!.prepare(id) !== 'error')
    if (!fallback) {
      go('home')
      notify('Não foi possível carregar os carros. Recarregue a página para tentar de novo.')
    } else {
      notify('Falha ao carregar o ' + cars[options.car].name + '. Usando o ' + cars[fallback].name + '.')
      options.car = fallback
      rotation = garageAngle
      render()
    }
    requestAnimationFrame(loop)
    return
  }
  if (view === 'race') {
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
    audio.update(race)
    showHud()
    world!.render(race, options, dt)
    if (race.crash) finish()
  } else if (view === 'garage') {
    if (!options.reduced && drag === undefined) rotation += dt * 0.095
    world!.render(race, options, dt, true, rotation)
  } else if (view === 'crash') {
    world!.render(race, options, dt)
    if ((crashTime -= dt) <= 0) go(lastResult.score ? 'sign' : 'over')
  } else renderMenu(dt)
  requestAnimationFrame(loop)
}
document.addEventListener('pointermove', (e) => {
  if (view === 'garage' && drag !== undefined) {
    rotation += (e.clientX - drag) * 0.011
    drag = e.clientX
    return
  }
  const el = (e.target as Element).closest<HTMLElement>('.row')
  if (el && e.pointerType === 'mouse' && rows().indexOf(el) !== selected) highlight(rows().indexOf(el))
})
document.addEventListener('click', (e) => {
  if (menu?.playingOpening) return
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
  if (view === 'garage' && !el.closest('a,button,.row')) drag = e.clientX
  const key = el.closest<HTMLElement>('[data-key]')
  if (key && view === 'race') {
    key.setPointerCapture(e.pointerId)
    touches.set(e.pointerId, key.dataset.key!)
    key.classList.add('held')
  }
})
function release(e: PointerEvent) {
  drag = undefined
  touches.delete(e.pointerId)
  ;(e.target as Element).closest('[data-key]')?.classList.remove('held')
}
document.addEventListener('pointerup', release)
document.addEventListener('pointercancel', release)
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || view === 'crash') return
  audio.unlock()
  if (menu?.playingOpening) {
    e.preventDefault()
    return
  }
  const k = e.code
  if (e.target instanceof HTMLInputElement) {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      if (!e.repeat) act('register')
      return
    }
    if (!['Escape', 'ArrowUp', 'ArrowDown'].includes(k)) {
      // Keys still held from the race must not type into the name.
      if (e.repeat && e.key.length === 1) e.preventDefault()
      return
    }
  }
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
    if (current?.classList.contains('choice')) change(current.dataset.action!, delta)
  }
  if (!e.repeat && (k === 'Enter' || k === 'Space')) {
    const focus = document.activeElement as HTMLElement
    if (focus.matches('button:focus-visible') && focus.dataset.action) act(focus.dataset.action)
    else if (current) act(current.dataset.action!)
  }
})
document.addEventListener('input', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.id === 'name') typed = e.target.value
})
document.addEventListener('keyup', (e) => keys.delete(e.code))
document.addEventListener('fullscreenchange', utility)
window.addEventListener('resize', () => {
  if (view === 'pause' || view === 'sign' || view === 'over') world?.render(race, options, 0)
  else renderMenu()
})
window.addEventListener('blur', () => {
  if (view === 'race') go('pause')
  keys.clear()
  touches.clear()
  drag = undefined
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (view === 'race') go('pause')
    audio.stop(true)
  } else if (
    ['home', 'garage', 'records', 'songs'].includes(view) ||
    (['help', 'options', 'files'].includes(view) && prev === 'home')
  )
    audio.stop()
})
save()
audio.select(4)
try {
  menu?.startOpening(options)
  if (menu?.playingOpening) {
    ui.inert = true
    document.body.classList.add('opening')
  }
} catch (error) {
  console.warn('Abertura indisponível', error)
}
render()
last = performance.now()
requestAnimationFrame(loop)
