// Integrate once per track. No simulation history depends on frame rate.
export function scoreFlow({fps,frameCount,levelL,levelR,bass,onset,bands}){
  const values=new Float32Array(frameCount*4)
  let lift=0,turn=0,current=0,pressure=0
  for(let i=0;i<frameCount;i++){
    let mid=0
    for(let b=20;b<42;b++)mid+=bands[64*i+b]/22
    const energy=(levelL[i]+levelR[i])*.5
    current+=(.52*energy+.64*mid+.32*onset[i]-current)*(1-Math.exp(-7/fps))
    const push=.65*bass[i]+.67*onset[i]+.18*energy
    pressure+=(push-pressure)*(1-Math.exp(-(push>pressure?24:4)/fps))
    if(i){
      lift+=(1.2*pressure+.24*current)/fps
      turn+=(1.27*current+.27*pressure)/fps
    }
    values.set([lift,turn,pressure,current],i*4)
  }
  return {values,fps,frameCount}
}
export function readFlow(score,t,gain,target){
  if(!score){
    const a=2*Math.PI*t/.57
    target.set(.86*t-.025*Math.sin(a),.8*t-.018*Math.sin(t*2),.62+.31*Math.cos(a-1),.6+.15*Math.sin(t))
  }else{
    const f=Math.min(t*score.fps,score.frameCount-1)
    target.fromArray(score.values,4*Math.floor(f))
    for(let j=0;j<4;j++){
      const delta=score.values[4*Math.ceil(f)+j]-target.getComponent(j)
      target.setComponent(j,target.getComponent(j)+delta*(f%1))
    }
  }
  target.multiplyScalar(gain)
  target.x+=.19*t
  target.y+=.21*t
}
