import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  ChevronsUp,
  Disc3,
  Flame,
  Gamepad2,
  Gauge,
  House,
  Maximize,
  Minimize,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Thermometer,
  Timer,
  TriangleAlert,
  Trophy,
  Volume2,
  VolumeX,
  createElement,
} from 'lucide'
const icons = {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  ChevronsUp,
  Disc3,
  Flame,
  Gamepad2,
  Gauge,
  House,
  Maximize,
  Minimize,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Thermometer,
  Timer,
  TriangleAlert,
  Trophy,
  Volume2,
  VolumeX,
}
export type Icon = keyof typeof icons | 'Flag'
export function icon(name: Icon) {
  if (name === 'Flag')
    return '<svg viewBox="0 0 28 26" fill="currentColor"><path d="M4 25H1L6 2h3L4 25Z"/><g transform="skewX(-12)"><path d="M10 2h17v14H10z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 2h4.25v4.7H10zm8.5 0h4.25v4.7H18.5zm-4.25 4.67h4.25v4.7h-4.25zm8.5 0H27v4.7h-4.25zM10 11.33h4.25V16H10zm8.5 0h4.25V16H18.5z"/></g></svg>'
  return createElement(icons[name], { 'stroke-width': '2.4' }).outerHTML
}
export const logo = `<svg id="logo" role="img" aria-label="Calixtrão’s Mother Simulator, DUB edition REMIX, Remake" viewBox="0 0 2000 520" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="red" x2="0" y2="1"><stop stop-color="#ff5e43"/><stop offset=".44" stop-color="#e82021"/><stop offset=".51" stop-color="#bc0a11"/><stop offset="1" stop-color="#930710"/></linearGradient>
<linearGradient id="silver" x2="0" y2="1"><stop stop-color="#fffff4"/><stop offset=".41" stop-color="#f6f5ed"/><stop offset=".54" stop-color="#a8afb7"/><stop offset="1" stop-color="#fcfeff"/></linearGradient>
<text id="type" font-family="Anton" x="0" y="360" font-size="265" textLength="1848" lengthAdjust="spacingAndGlyphs">MOTHER SIMULATOR</text>
</defs>
<g transform="translate(154 0) skewX(-13)">
<g transform="translate(14 -17)">
<path fill="#dd1a1f" d="M50 52h144l-18 18H50zM91 82h75l-18 18H91zM818 52h151v18H800zM790 82h86v18H772z"/>
<text x="201" y="108" font-family="Russo One" font-size="97" textLength="581" lengthAdjust="spacingAndGlyphs" fill="url(#silver)" stroke="#110f13" stroke-width="13" paint-order="stroke">CALIXTRÃO’S</text>
</g>
<use href="#type" stroke="#1b151a" stroke-width="42" y="11"/>
<use href="#type" stroke="#89888e" stroke-width="36" y="8"/>
<use href="#type" stroke="#fffbee" stroke-width="34" stroke-linejoin="round"/>
<use href="#type" fill="url(#red)" stroke="#9d1314" stroke-width="3"/>
<g transform="translate(15 377)" font-family="Russo One">
<rect width="995" height="114" rx="18" fill="url(#silver)"/>
<rect x="602" y="6" width="386" height="102" rx="14" fill="#171921"/>
<text x="20" y="96" font-size="112" textLength="286" lengthAdjust="spacingAndGlyphs" fill="#141419">DUB</text>
<text x="328" y="89" style="text-transform:none" font-size="76" textLength="253" lengthAdjust="spacingAndGlyphs" fill="#141419">edition</text>
<text x="623" y="91" font-size="92" textLength="343" lengthAdjust="spacingAndGlyphs" fill="url(#silver)">REMIX</text>
<text x="1338" y="94" font-size="105" letter-spacing="8" textLength="480" lengthAdjust="spacingAndGlyphs" fill="url(#silver)" stroke="#110f13" stroke-width="13" paint-order="stroke">REMAKE</text>
</g>
</g>
</svg>`

// Uneven silkscreen edges for the highlighted menu row.
function swipe() {
  let seed = 41
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let paths = ''
  for (let i = 0; i < 145; i++) {
    const y = 6 + rand() * 66,
      x = 3 + rand() * 39,
      w = 360 + rand() * 70
    paths +=
      '<path d="M' +
      x +
      ' ' +
      y +
      'l' +
      w +
      ' ' +
      -rand() * 4 +
      'h-34l-' +
      (w - 38) +
      ' ' +
      (1 + rand() * 5) +
      'z"/>'
  }
  return (
    'url("data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 485 80" preserveAspectRatio="none" fill="white"><path d="M28 9L397 6L375 69L16 73Z"/>' +
        paths +
        '</svg>',
    ) +
    '")'
  )
}
document.documentElement.style.setProperty('--swipe', swipe())

// Let the browser choose one supported format. Removing a failed AVIF source retries with PNG.
export function illustration(name: 'rio' | 'capa', onLoad?: (image: HTMLImageElement) => void) {
  const picture = document.createElement('picture')
  const avif = document.createElement('source')
  avif.type = 'image/avif'
  avif.srcset = `/images/${name}.avif`
  const image = new Image()
  image.alt = ''
  picture.append(avif, image)
  image.onload = () => onLoad?.(image)
  image.onerror = () => {
    if (image.currentSrc.endsWith('.avif')) avif.remove()
    else image.hidden = true
  }
  image.src = `/images/${name}.png`
  return picture
}
