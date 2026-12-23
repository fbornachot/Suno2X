import surfaceVertex from './surface.vert?raw'
import surfaceFragment from './surface.frag?raw'
import * as THREE from 'three'
import sprayVertex from './spray.vert?raw'
import sprayFragment from './spray.frag?raw'
import {recentImpacts} from './impacts.js'

const profiles = {
  ambient: [.43, .58, .48],
  pop: [1, 1, 1],
  rock: [1.46, 1.24, 1.43]
}

export function createResonance(shared,random) {
  const scene=new THREE.Scene()
  const uniforms={
    ...shared,
    origin:{value:new THREE.Vector2()},
    sources:{value:Array.from({length:5},()=>new THREE.Vector2())},
    maskRadii:{value:new THREE.Vector2()},
    medium:{value:1},
    motion:{value:new THREE.Vector4()},
    shine:{value:1},
    anchor:{value:new THREE.Vector2()},
    crop:{value:new THREE.Vector2()},
    protection:{value:1},
    gain:{value:1},
    cover:{value:null},
    shocks:{value:Array.from({length:5},()=>new THREE.Vector4())},
    style:{value:new THREE.Vector3()}
  }
  const surface=new THREE.ShaderMaterial({
    uniforms,vertexShader:surfaceVertex,fragmentShader:surfaceFragment,side:THREE.DoubleSide
  })
  const sheet=new THREE.Mesh(new THREE.PlaneGeometry(2.14,2.14,364,300),surface)
  const sphere=new THREE.SphereGeometry(1,10,8)
  const geometry=new THREE.InstancedBufferGeometry()
  geometry.setIndex(sphere.index)
  geometry.setAttribute('position',sphere.attributes.position)
  geometry.setAttribute('normal',sphere.attributes.normal)
  geometry.instanceCount=800
  geometry.setAttribute('scatter',new THREE.InstancedBufferAttribute(
    Float32Array.from({length:geometry.instanceCount*4},random),4))
  const surfaceSpray=new THREE.ShaderMaterial({
    uniforms,vertexShader:sprayVertex,fragmentShader:sprayFragment,defines:{SURFACE_V2:1},
    transparent:true,depthWrite:false
  })
  const spray=new THREE.Mesh(geometry,surfaceSpray)
  sheet.frustumCulled=spray.frustumCulled=false
  scene.add(sheet,spray)
  let current
  function frame({image,focus,profile,protection,impacts,gain,settings}) {
    if(current!==image){
      uniforms.cover.value?.dispose()
      const map=new THREE.CanvasTexture(image)
      map.colorSpace=THREE.SRGBColorSpace
      map.wrapS=map.wrapT=THREE.MirroredRepeatWrapping
      uniforms.cover.value=map
      current=image
    }
    const {x:w,y:h}=shared.resolution.value
    const ratio=w/h*image.height/image.width
    const crop=uniforms.crop.value.set(Math.min(ratio,1),Math.min(1/ratio,1))
    const anchor=uniforms.anchor.value
    anchor.x=THREE.MathUtils.clamp(focus.x,crop.x/2,1-crop.x/2)
    anchor.y=THREE.MathUtils.clamp(focus.y,crop.y/2,1-crop.y/2)
    const origin=uniforms.origin.value
    origin.x=(focus.x-anchor.x)*w/(crop.x*Math.min(w,h))
    origin.y=(focus.y-anchor.y)*h/(crop.y*Math.min(w,h))
    uniforms.protection.value=protection
    uniforms.gain.value=gain
    uniforms.style.value.fromArray(profiles[profile])
    const latest=recentImpacts(impacts,shared.time.value,uniforms.shocks.value)
    const {medium,shape,radius,swell,shock,depth,fine,shine}=settings
    uniforms.medium.value=medium
    uniforms.motion.value.set(swell,shock,depth,fine)
    uniforms.shine.value=shine
    uniforms.maskRadii.value.set(radius,shape==='ellipse'?radius*1.35:radius)
    uniforms.protection.value=shape==='none'?0:protection
    locateWaves(uniforms,settings,latest)
    return scene
  }
  return {
    frame,
    dispose(){
      uniforms.cover.value?.dispose()
      sheet.geometry.dispose()
      geometry.dispose()
      surface.dispose()
      surfaceSpray.dispose()
    }
  }
}

// Launch points use screen coordinates, independently from the image crop.
function locateWaves(uniforms,{source,emitter},latest) {
  const size=uniforms.resolution.value
  const scale=Math.min(size.x,size.y)
  const seed=uniforms.seed.value
  uniforms.shocks.value.forEach((event,index)=>{
    const start=uniforms.time.value-event.x
    const center=uniforms.sources.value[index]
    let {x,y}=emitter
    if(source==='moving'){
      x+=.31*Math.sin(start*1.16+seed)
      y+=.29*Math.cos(start*.84+seed*3.1)
    }else if(source==='multiple'){
      // Cycle launch sites by attack index, independent of tempo and seeking.
      const slot=Math.abs(latest-index)%3
      if(slot!==0){
        x=slot===1?.18:.82
        y=.5+.3*Math.sin(start*1.82+seed)
      }
    }
    center.set((THREE.MathUtils.clamp(x,0,1)-.5)*size.x/scale,
               (THREE.MathUtils.clamp(y,0,1)-.5)*size.y/scale)
  })
}
