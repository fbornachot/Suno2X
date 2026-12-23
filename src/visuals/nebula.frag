precision highp sampler3D;
uniform sampler3D noiseMap;
uniform vec3 colorA,colorB,colorC;
uniform vec2 resolution;
uniform vec4 audio,flow;
uniform float time,hit,seed,powerFlow,glow;
uniform bool storm;
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float n(vec3 p){
  vec3 f=fract(p);
  return texture(noiseMap,(floor(p)+f*f*(3.-2.*f)+.5)/64.).r-.5;
}
float haze(vec3 p){
  float v=n(p);
  p.xy=rot(.86)*p.xy;
  v+=.48*n(p*2.08)+.24*n(p*4.29)+.115*n(p*8.81)+.054*n(p*18.);
  return v;
}
float line(float d,float w){return w*w/(d*d+w*w);}
vec3 tint(float x){
 return mix(mix(colorA,colorB,smoothstep(.03,.54,x)),colorC,smoothstep(.5,.97,x));
}
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  vec2 p=(uv-.5)*resolution/min(resolution.x,resolution.y);
  float t=flow.y*powerFlow+seed*9.1;
  float lift=flow.x*powerFlow;
  float throb=flow.z;
  float light=glow*(.59+.47*audio.w+.64*hit);
  vec2 q=rot(.46+.51*sin(.23*t)+seed*2.4)*p;
  q*=1.24/(1.+.085*throb);
  q+=vec2(.21*sin(.53*t),.17*cos(.63*t));
  // Differential rotation around two travelling eddies.
  vec2 a=vec2(.37*cos(t*.62),.33*sin(t*.4));
  vec2 b=vec2(-.45*sin(t*.39+1.),.43*cos(t*.55+1.));
  q=a+rot((2.8+.5*sin(t*.81))*exp(-5.3*dot(q-a,q-a)))*(q-a);
  q=b+rot(-2.3*exp(-6.9*dot(q-b,q-b)))*(q-b);
  vec3 v=vec3(q*2.35,.17*t+seed*10.);
  vec2 current=vec2(haze(v+vec3(3.,.1*lift,7.)),haze(v.yzx+vec3(7.,0.,-.23*t)));
  vec2 r=q+.33*current;
  float fog=haze(vec3(r*4.,.23*t));
  float fine=haze(vec3(r*vec2(8.,17.),.59*t)+fog*.43);
  float k=.5+.4*sin(3.8*q.x-2.2*q.y+.51*t+1.5*current.y);
  vec3 pigment=tint(k);
  vec3 col=vec3(.001,.0016,.006);
  col+=pigment*pow(max(0.,fog+.56),3.)*.28;
  // Curled sheets. Filaments bunch together at the folds.
  for(int i=0;i<3;i++){
    float index=float(i);
    vec2 s=rot(index*1.14)*r;
    float phase=3.7*s.x+.62*t+index*3.;
    float d=s.y+.21*sin(phase)+.093*sin(2.*phase-.31*lift)+
            .087*fog+.021*fine+.23*cos(index*2.1+.3*lift);
    float field=d+.04*sin(phase*.6+fog*4.);
    float w=max(.0012,min(.009,.55*fwidth(field)));
    float crest=line(field,w)+.23*line(field,.011)+.13*line(field,.043);
    float folds=sin(119.*field+fine*4.+.91*lift);
    float fringe=line(folds,.18)*exp(-abs(field)*15.);
    float rays=pow(max(0.,.56+fine*.62),2.)*exp(-4.4*abs(d));
    float density=.18+.83*smoothstep(-.35,.69,cos(phase*.83+.76*t+fog*2.)+.4*fine);
    vec3 hue=tint(.5+.47*sin(k*3.+index*2.7+2.6*field+.36*t));
    col+=density*((.39*fringe+.63*rays+1.23*crest)*hue+vec3(.38)*crest*crest);
    col+=.078*hue*exp(-abs(d)*6.)*(1.+fog);
  }
  if(storm){
    vec3 sky=vec3(p*vec2(2.7,3.8)+vec2(.21*t,.16*lift),.22*t);
    float billow=haze(sky+fog*.47);
    float cloud=haze(sky*2.7+billow)+.25*fine;
    float height=clamp(.32+billow+.34*cloud,0.,1.);
    float scatter=pow(height,2.)*(.23+.72*throb+.8*hit);
    col=col*(.25-.18*height)+mix(pigment,colorB,.43)*.38*scatter;
    col+=.062*scatter*max(.0,cloud+.32);
  }
  col*=light;
  col+=.014*pigment*(.4+flow.w);
  col*=1.-.4*dot(uv-.5,uv-.5);
  gl_FragColor=vec4(1.-exp(-col*1.57),1.);
  #include <colorspace_fragment>
}
