import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  CarFront,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Disc3,
  Flame,
  Gamepad2,
  House,
  Maximize,
  Minimize,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Settings,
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
  CarFront,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Disc3,
  Flame,
  Gamepad2,
  House,
  Maximize,
  Minimize,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Settings,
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
export const logo = `<svg viewBox="0 0 555 335" id="logo" role="img" aria-label="Calixtrão's Mother Simulator, DUB edition REMIX">
<defs>
 <linearGradient id="steel" x2="0" y2="1">
 <stop stop-color="#fff"/><stop offset=".27" stop-color="#f5f6ff"/><stop offset=".49" stop-color="#ccd3e2"/><stop offset=".505" stop-color="#777d91"/><stop offset=".56" stop-color="#9ba4bc"/><stop offset=".81" stop-color="#ecf4ff"/><stop offset=".99" stop-color="#fff"/>
 </linearGradient>
 <g id="type" text-anchor="middle" font-family="Anton" letter-spacing="3">
  <text x="290" y="170" font-size="121" textLength="460" lengthAdjust="spacingAndGlyphs">MOTHER</text>
  <text x="290" y="256" font-size="87" textLength="460" lengthAdjust="spacingAndGlyphs">SIMULATOR</text>
 </g>
</defs>
<g transform="translate(20 18) rotate(-5 258 156) skewX(-12)">
 <g transform="translate(13 -4)">
 <use href="#type" y="7" stroke="#00000c" stroke-width="17"/>
 <use href="#type" y="4" stroke="#57556d" stroke-width="11"/>
 <use href="#type" stroke="#060511" stroke-width="10"/>
 <use href="#type" fill="url(#steel)" stroke="#fff" stroke-width="1.6" paint-order="stroke"/>
 <g fill="#ff155f"><path d="M56 26h81l-5 10H77zM78 40h54l-5 9h-25zM447 26h88l-22 10h-71zM442 40h56l-24 9h-37z"/></g>
 <text font-family="Russo One" fill="white" stroke="#130c1d" paint-order="stroke" stroke-width="6" font-size="39" x="144" y="53" textLength="284" lengthAdjust="spacingAndGlyphs" letter-spacing="1">CALIXTRÃO’S</text>
 <g transform="translate(131,264)">
 <rect fill="#0a0812" stroke="white" stroke-width="2.5" x="0" y="0" width="210" height="37"/>
 <text x="5" y="31" font-family="Russo One" font-size="35" fill="white" textLength="104" lengthAdjust="spacingAndGlyphs">DUB</text>
 <text x="111" y="28" font-family="Barlow" font-weight="800" style="text-transform:none" font-size="28" fill="white" textLength="88" lengthAdjust="spacingAndGlyphs">edition</text>
 <text transform="translate(209 36) rotate(-4)" font-size="48" font-family="Permanent Marker" fill="#ff165f" stroke="#130312" stroke-width="8" paint-order="stroke" textLength="139" lengthAdjust="spacingAndGlyphs">REMIX</text>
 </g>
 </g>
</g></svg>`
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
