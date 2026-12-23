import * as THREE from 'three'
import {recentImpacts} from './impacts.js'

// Grow a branching channel for each onset. Its shorter leaders remain
// attached to the same parent vertex as the channel flexes and fades.
export function createStorm(u){
  const events=Array.from({length:5},()=>new THREE.Vector4())
  const geometry=new THREE.BufferGeometry()
  const capacity=18000
  const xyz=new Float32Array(capacity*3), profile=new Float32Array(capacity*3)
  const indices=[]
  for(let i=0;i<capacity-2;i+=2)indices.push(i,i+2,i+1,i+1,i+2,i+3)
  geometry.setIndex(indices)
  for(const [key,array] of [['position',xyz],['profile',profile]])
    geometry.setAttribute(key,new THREE.BufferAttribute(array,3).setUsage(THREE.DynamicDrawUsage))
  const mesh=new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    uniforms:u,transparent:true,blending:THREE.AdditiveBlending,depthTest:false,depthWrite:false,
    vertexShader:`
    uniform vec2 resolution;
    attribute vec3 profile;
    varying vec3 v;
    void main(){
      v=profile;
      gl_Position=vec4(2.*position.xy*min(resolution.x,resolution.y)/resolution,0.,1.);
    }`,
    fragmentShader:`
    uniform vec3 colorA,colorB,colorC;
    varying vec3 v;
    void main(){
      float r=abs(v.x);
      float w=max(.032,.39*fwidth(v.x));
      vec3 tint=mix(mix(colorA,colorB,smoothstep(0.,.56,v.z)),colorC,smoothstep(.45,1.,v.z));
      float core=w*w/(w*w+r*r);
      float halo=.52*exp(-r*5.)+.17*exp(-r*2.7);
      gl_FragColor=vec4((tint*(halo+.67*core)+vec3(.95,.97,1.)*core)*v.y*(1.-r),1.);
    }`
  }))
  mesh.frustumCulled=false
  mesh.renderOrder=1
  let cursor=0
  function channel(x,y,dx,dy,count,depth,width,level,tone,key,age){
    let state=key|0
    const rnd=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
    const length=Math.hypot(dx,dy)
    const ux=dx/length,uy=dy/length
    const bends=new Float32Array(count+1)
    for(let n=count;n>1;n/=2){
      for(let j=0;j<count;j+=n){
        const phase=rnd()*6.28
        const wiggle=Math.sin(phase+age*(5+Math.sqrt(count/n)*3))
        bends[j+n/2]=(bends[j]+bends[j+n])*.5+length*(n/count)**.83*((rnd()-.5)*.51+.067*wiggle)
      }
    }
    const start=cursor
    for(let j=0;j<=count;j++){
      const s=j/count,off=bends[j]
      const extent=width*(1-.79*s*Number(depth>0))
      const brightness=level*(.78+.22*rnd())*(depth===0?1:1-s*s)
      for(const side of [-1,1]){
        const d=off+side*extent
        xyz[cursor*3]=x+dx*s-uy*d
        xyz[cursor*3+1]=y+dy*s+ux*d
        profile[cursor*3]=side
        profile[cursor*3+1]=brightness
        profile[cursor*3+2]=tone+.19*Math.sin(s*9+age*7)
        cursor++
      }
    }
    // Duplicate the join to make the triangles between strips degenerate.
    if(start){
      for(const buffer of [xyz,profile]){
        buffer.copyWithin(3*(start-2),3*(start-3),3*(start-2))
        buffer.copyWithin(3*(start-1),3*start,3*(start+1))
      }
    }
    cursor+=2
    if(depth>=2)return
    const branches=depth?2:11
    for(let k=0;k<branches;k++){
      const j=Math.floor((.11+.77*(k+rnd())/branches)*count)
      const dir=Math.atan2(dy,dx)+(rnd()>.5?1:-1)*(.35+1.23*rnd())
      const size=length*(.065+.23*rnd())*(depth?1.67:1)
      channel(x+dx*j/count-uy*bends[j],y+dy*j/count+ux*bends[j],
        size*Math.cos(dir),size*Math.sin(dir),depth?8:32,depth+1,width*.56,
        level*(.38+.51*rnd()),tone+.28*(rnd()-.5),state,age)
    }
  }
  function update(impacts,gain){
    cursor=0
    const t=u.time.value
    const latest=recentImpacts(impacts,t,events)
    const {x,y}=u.resolution.value
    const w=x/Math.min(x,y),h=y/Math.min(x,y)
    for(let i=0;i<3;i++){
      const {x:age,y:strength}=events[i]
      const id=latest-i+u.seed.value*131
      if(age>.85||!strength||!gain)continue
      const angle=id*2.39996+.61
      const from=.34*Math.sin(angle*5.36),to=.34*Math.cos(angle*2.71)
      const horizontal=(id%3===0)!==(h>w)
      const bright=2.06*strength*gain*u.glow.value*Math.exp(-age*4.7)*(.87+.22*Math.cos(age*46))
      channel(horizontal?-.6*w:from*w,horizontal?from*h:-.6*h,
        horizontal?1.2*w:(to-from)*w,horizontal?(to-from)*h:1.2*h,128,0,.03+.026*strength,bright,
        .5+.37*Math.sin(angle),Math.imul(id+89,1384321),age*u.powerFlow.value)
    }
    geometry.setDrawRange(0,Math.max(0,cursor-4)*3)
    for(const attr of Object.values(geometry.attributes)){
      attr.clearUpdateRanges()
      if(cursor){attr.addUpdateRange(0,cursor*3);attr.needsUpdate=true}
    }
  }
  return {mesh,update}
}
