import {Color, SRGBColorSpace} from 'three'

import { PALETTES as palettes } from './settings'

const stops = palettes.map(row => row.slice(1).map(hex => new Color(hex)))
const tones = stops.map(row => row.map(color => color.getHSL({}, SRGBColorSpace)))
const clamp = x => Math.min(1, Math.max(0, x))
const smooth = x => x*x*(3-2*x)

// A lookup by song time keeps colour, PNG captures and seeking in sync.
// Integrate the musical mode slowly. Reserve rapid transitions for strong attacks.
export function scoreColors({fps, frameCount, onset, bass, bands, levelL, levelR}) {
  const musical = new Float32Array(frameCount)
  const explosive = new Float32Array(frameCount)
  const peaks = []
  for (let i=1; i<frameCount; i++) {
    if (onset[i] > onset[i-1] && onset[i] > .06) peaks.push(onset[i])
  }
  peaks.sort((a,b) => a-b)
  const threshold = Math.max(.22, (peaks[Math.floor(peaks.length*.75)] || .5)*.84)
  let bed=0, motion=0, phase=0, last=-Infinity, changes=0, accent=0
  for (let i=0; i<frameCount; i++) {
    const level = .5*(levelL[i]+levelR[i])
    let treble=0
    for (let b=42; b<64; b++) treble+=bands[i*64+b]/22
    const energy = .52*level + .31*bass[i] + .17*treble
    bed += (energy-bed)/(fps*1.55)
    const rise = clamp((energy-bed)*4)
    const strength = onset[i]
    const attack = strength > (onset[i-1] || 0)
    const sound = clamp(level*5)
    const rate = sound*(.085 + .31*energy + .18*treble + .38*rise + .19*strength)
    motion += (rate-motion)/(fps*.32)
    phase += motion/fps
    musical[i]=phase
    const t=i/fps
    const returnOfBass = bass[i]>.47 && energy>bed+.11
    if (attack && level>.1 && t-last>.62 &&
        (strength>=threshold || (returnOfBass && strength>.14))) {
      last=t
      changes++
      accent=returnOfBass ? .14 : .25
    }
    explosive[i]=changes ? changes-1+smooth(clamp((t-last)/accent)) : 0
  }
  return {musical, explosive, fps}
}

function position(mode,t,score) {
  if (mode==='fixed') return 0
  if (mode==='evolving') return t/7
  if (!score) {
    if (mode==='musical') return t*.38 + .06*Math.sin(t*3)
    const pulse=t/1.14
    return Math.floor(pulse)+smooth(clamp((pulse%1)*5))
  }
  const track=score[mode]
  const frame=Math.min(track.length-1,Math.max(0,t*score.fps))
  const i=Math.floor(frame)
  return track[i]+(frame-i)*(track[Math.min(track.length-1,i+1)]-track[i])
}

// Interpolate the shortest arc on the colour wheel to keep the middle
// of a blue-to-orange transition saturated.
export function samplePalette(mode, t, base, score) {
  const step = position(mode,t,score)
  const current=(base+Math.floor(step))%palettes.length
  const next=(current+1)%palettes.length
  const blend=mode==='evolving' ? smooth(step%1) : step%1
  const colors = blend===0 ? stops[current] : tones[current].map((a,i)=>{
    const b=tones[next][i]
    const arc=((b.h-a.h+1.5)%1)-.5
    return new Color().setHSL(a.h+arc*blend,a.s+(b.s-a.s)*blend,a.l+(b.l-a.l)*blend,SRGBColorSpace)
  })
  return {colors, current, next, blend}
}
