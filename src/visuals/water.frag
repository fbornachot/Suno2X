precision highp sampler3D;
uniform sampler3D noiseMap;
uniform vec3 colorA,colorB,colorC;
uniform vec2 resolution;
uniform vec4 audio,flow;
uniform float time,hit,seed,powerFlow,glow;
uniform bool swirl;
// currents
float noiseAt(vec3 p){
  vec3 f=fract(p);
  return texture(noiseMap,(floor(p)+f*f*(3.-2.*f)+.5)/64.).r-.5;
}
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  vec2 aspect=resolution/min(resolution.x,resolution.y);
  vec2 p=(uv-.5)*aspect;
  float t=flow.y*powerFlow+seed*15.1;
  float k=flow.x*powerFlow;
  float depth=uv.y*aspect.y;
  vec3 color=vec3(.001,.002,.009);
  vec3 g=vec3(p*2.7,.3*t);
  float veil=noiseAt(g)+.48*noiseAt(g*2.3)+.21*noiseAt(g*4.86);
  float mist=noiseAt(g*1.7+veil+vec3(0.,-.45*k,0.))+.4*noiseAt(g*5.2+veil);
  for(int j=0;j<3;j++){
    float index=float(j);
    float x=(.34*(index-1.)+.085*sin(t*.71+index*2.6))*aspect.x;
    float d=p.x-x;
    float ray=d/(depth+.27)+.05*veil;
    float shafts=noiseAt(vec3(11.*ray,.65*t,index*2.))+.54*noiseAt(vec3(31.*ray,.3*k,3.3*index));
    float cone=exp(-ray*ray*1.87)*exp(-depth*2.36);
    float lamp=exp(-abs(d)*6.7-depth*10.)*(.45+.7*flow.z);
    vec3 hue=j==0?colorA:(j==1?colorB:colorC);
    color+=hue*(lamp+cone*max(.015,.14+.32*shafts+.13*mist)+.012*exp(-abs(d)*2.1)*(.81+mist));
  }
  color+=mix(colorA,colorC,.5+.42*sin(p.x*3.+t))*(.009+.014*veil+.008*mist);
  vec2 water=currents(p,aspect,t,.52,true)/aspect;
  float plume=0.;
  for(int j=0;j<2;j++){
    float dx=water.x-stream(water.y,t,j==0?-1.:1.);
    float v=noiseAt(vec3(11.*dx,water.y*5.-.62*k,.36*t));
    float d=abs(dx+.04*v);
    plume+=exp(-12.*d)*(.092+.096*v)+.045*exp(-abs(d-.06)*94.);
  }
  color+=mix(colorA,colorC,smoothstep(-.4,.4,water.x+.16*mist))*plume*(swirl?1.:.18)*smoothstep(.2,2.1,k);
  color*=glow*(.66+.43*audio.w+.3*hit);
  color+=colorB*.013*uv.y;
  gl_FragColor=vec4(1.-exp(-max(color,vec3(0.))),1.);
  #include <colorspace_fragment>
}
