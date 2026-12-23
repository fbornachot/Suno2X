// Score the attacks once so the wave fronts and ejected droplets can be
// reconstructed at an arbitrary song position, including after a backward seek.
export function findImpacts({fps, frameCount, onset, bass, levelL, levelR, bands}) {
  const events = []
  let slowBass = 0
  let bed = 0
  for (let i=0; i<frameCount-1; i++) {
    const energy = .5*(levelL[i]+levelR[i])
    const kick = Math.max(0, bass[i]-slowBass)
    const rise = Math.max(0,energy-bed)
    slowBass += (bass[i]-slowBass)*.14
    bed += (energy-bed)*.07
    if (energy<.045) continue
    const peak = onset[i] > (onset[i-1] || 0) && onset[i] >= onset[i+1]
    if (!peak && kick<.23 && rise<.19) continue
    const impulse = Math.min(1, (peak ? .87*onset[i] : 0) + .87*kick + .54*rise)
    if (impulse<.15) continue
    let treble=0
    for (let b=42;b<64;b++) treble+=bands[i*64+b]/22
    const event={time:i/fps, strength:impulse, bass:bass[i], treble}
    const last=events.at(-1)
    if (!last || event.time-last.time>.19) events.push(event)
    else if (event.time-last.time<.095 && event.strength>last.strength) events[events.length-1]=event
  }
  return events
}

export function recentImpacts(list,time,target) {
  let lo=0, hi=list?.length || 0
  while (lo<hi) {
    const mid=Math.floor((lo+hi)/2)
    if (list[mid].time<=time) lo=mid+1
    else hi=mid
  }
  for(let i=0;i<target.length;i++){
    if (!list) {
      const n=Math.floor(time/.57)-i
      target[i].set(time-n*.57, n%2===0 ? 1 : .65, .76, .53)
      continue
    }
    const event=list[lo-1-i]
    if (event && time-event.time < 2.5) target[i].set(time-event.time,event.strength,event.bass,event.treble)
    else target[i].set(3,0,0,0)
  }
  return list ? lo-1 : Math.floor(time/.57)
}
