import currents from './currents.glsl?raw'
import * as THREE from 'three'
import {readFlow} from './flow.js'
import {createStorm} from './storm.js'
import nebula from './nebula.frag?raw'
import water from './water.frag?raw'
import driftVertex from './drift.vert?raw'
import driftFragment from './drift.frag?raw'

export function createImmersive(shared,plane,random){
  const scene=new THREE.Scene()
  const u={...shared,flow:{value:new THREE.Vector4()}}
  for(const name of ['powerFlow','glow','water','swirl','storm'])u[name]={value:0}
  const fields=[nebula,water.replace('// currents',currents)].map(fragmentShader=>new THREE.ShaderMaterial({
    uniforms:u,vertexShader:plane.material.vertexShader,fragmentShader,depthTest:false,depthWrite:false
  }))
  const field=new THREE.Mesh(plane.geometry,fields[0])
  const geo=new THREE.BufferGeometry()
  const count=44000
  for(const [name,n] of [['position',3],['phase',4]]){
    geo.setAttribute(name,new THREE.BufferAttribute(Float32Array.from({length:count*n},random),n))
  }
  const flakes=new THREE.Points(geo,new THREE.ShaderMaterial({
    uniforms:u,vertexShader:driftVertex.replace('// currents',currents),fragmentShader:driftFragment,depthTest:false,depthWrite:false,
    transparent:true,blending:THREE.AdditiveBlending
  }))
  field.frustumCulled=flakes.frustumCulled=false
  const storm=createStorm(u)
  scene.add(field,storm.mesh,flakes)
  return {
    frame({mode,score,impacts,gain,speed,density,glow}){
      readFlow(score,shared.time.value,gain,u.flow.value)
      u.powerFlow.value=speed
      u.glow.value=glow
      const wet=mode==='stardust'||mode==='vortex'
      u.water.value=wet
      u.swirl.value=mode==='vortex'
      u.storm.value=storm.mesh.visible=mode==='storm'
      if(storm.mesh.visible)storm.update(impacts,gain)
      field.material=fields[wet?1:0]
      geo.setDrawRange(0,Math.min(count,Math.round((wet?21000:5600)*density)))
      return scene
    },
    dispose(){
      for(const m of [...fields,flakes.material,storm.mesh.material])m.dispose()
      geo.dispose()
      storm.mesh.geometry.dispose()
    }
  }
}
