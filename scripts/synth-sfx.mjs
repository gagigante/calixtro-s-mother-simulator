// Draw the quarter-mile sound effects from noise and sine waves, with no samples.
// Usage: node scripts/synth-sfx.mjs
import { writeFileSync } from 'node:fs'

const rate = 22050
let seed = 7
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
const decay = (t, k) => Math.exp(-t * k)
const swell = (t, at, width) => Math.exp(-(((t - at) / width) ** 2))

// One-pole low-pass. The cutoff may change along the sound.
function lowpass() {
  let y = 0
  return (x, hz) => (y += (x - y) * (1 - Math.exp((-2 * Math.PI * hz) / rate)))
}

function render(name, seconds, voice) {
  const samples = Array.from({ length: Math.round(seconds * rate) }, (_, i) => voice(i / rate))
  const peak = Math.max(...samples.map(Math.abs))
  const data = Buffer.alloc(44 + samples.length * 2)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + samples.length * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24)
  data.writeUInt32LE(rate * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((s, i) => {
    // Fade the last few milliseconds so the sound never ends on a click.
    const fade = Math.min(1, (samples.length - i) / 220)
    data.writeInt16LE(Math.round((s / peak) * 0.89 * fade * 32767), 44 + i * 2)
  })
  writeFileSync(new URL('../public/audio/' + name + '.wav', import.meta.url), data)
  console.log(name + '.wav', data.length + ' bytes')
}
const tone = (t, hz) => Math.sin(2 * Math.PI * hz * t)

{
  // Lever knock, then the wastegate letting go.
  const air = lowpass()
  render('shift', 0.34, (t) => {
    const knock = tone(t, 190) * decay(t, 60) + tone(t, 1240) * decay(t, 130) * 0.4
    const hiss = (noise() - air(noise(), 2600)) * swell(t, 0.11, 0.06) * 0.55
    return knock + hiss
  })
}
{
  const body = lowpass()
  render('thud', 0.42, (t) => {
    const drop = Math.sin(2 * Math.PI * (118 * t - 90 * t * t)) * decay(t, 13)
    return drop + body(noise(), 700) * decay(t, 24) * 1.7
  })
}
{
  // Five hollow plastic knocks.
  const hits = [0, 0.045, 0.1, 0.19, 0.3]
  render('cones', 0.52, (t) =>
    hits.reduce((sum, at, i) => {
      const u = t - at
      if (u < 0) return sum
      const hz = 330 + i * 57
      return (
        sum + (tone(u, hz) + tone(u, hz * 2.3) * 0.5 + noise() * 0.35) * decay(u, 42) * (1 - i * 0.13)
      )
    }, 0),
  )
}
{
  const air = lowpass()
  render('whoosh', 0.75, (t) => air(noise(), 380 + 2400 * swell(t, 0.3, 0.16)) * swell(t, 0.3, 0.17))
}
{
  // The bang, rattling metal and a long hiss of steam.
  const boom = lowpass(),
    steam = lowpass()
  render('blown', 1.9, (t) => {
    const bang = (boom(noise(), 1500 * decay(t, 9) + 130) * 2.6 + tone(t, 62)) * decay(t, 7)
    const rattle =
      tone(t, 480 + 130 * Math.sign(tone(t, 23))) * Math.max(0, tone(t, 23)) * decay(t, 5) * 0.25
    const hiss = (noise() - steam(noise(), 3000)) * Math.min(1, t * 6) * decay(t, 1.7) * 0.22
    return bang + rattle + hiss
  })
}
{
  const water = lowpass()
  render('splash', 1.5, (t) => {
    const crash = water(noise(), 4200 * decay(t, 2.6) + 260) * Math.min(1, t * 60) * decay(t, 3.4) * 1.8
    return crash + tone(t, 74 - 20 * t) * decay(t, 9)
  })
}
