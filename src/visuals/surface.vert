uniform vec2 resolution, origin, maskRadii;
uniform vec2 sources[5];
uniform float time, seed, gain, protection;
uniform vec3 style;
uniform vec4 audio, shocks[5];
uniform vec4 motion; // swell, impulses, thickness, capillary ripples
varying vec3 surface;
varying vec2 slope;
varying float impulse;

// Deep water dispersion. Each train travels at its own speed and bearing.
// Sharpen crests by adding the second harmonic, keeping the gradient analytic.
void train(inout vec3 field, vec2 p, vec2 dir, float k, float amplitude, float t) {
  float phase=k*dot(p,dir)-sqrt(1.82*k)*t;
  float s=sin(phase), c=cos(phase);
  field.x+=amplitude*(s-.17*c*c);
  field.yz+=amplitude*k*dir*c*(1.+.34*s);
}

void main(){
  vec2 aspect=resolution/min(resolution.x,resolution.y);
  vec2 p=position.xy*.5*aspect;
  float t=time*style.y+seed*3.71;
  float turn=seed*1.912+.18*sin(t*.27);
  mat2 spin=mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
  // Long waves advect the short ripples across the whole surface.
  vec2 q=spin*p;
  vec2 swell=vec2(sin(5.2*q.y+.7*t)+.47*sin(11.*q.x-1.6*t),
                  cos(4.3*q.x-.9*t)+.31*cos(9.*q.y+1.3*t));
  vec2 flow=q+.057*swell;
  vec3 water=vec3(0.);
  train(water,flow,vec2(.8,.6),10.4,.010,t);
  train(water,flow,vec2(-.28,.96),16.7,.0079,t);
  train(water,flow,vec2(-.97,-.24),22.1,.0046,t);
  train(water,flow,vec2(.51,-.86),32.9,.0026,t);
  train(water,flow,vec2(.22,.976),46.3,.0017,t);
  water*=motion.x*(1.13+.66*audio.x+.34*audio.y);
  vec3 ripples=vec3(0.);
  vec2 fine=flow+swell*.013;
  train(ripples,fine,vec2(.87,.49),61.3,.00078,t);
  train(ripples,fine,vec2(-.46,.888),79.1,.00052,t);
  train(ripples,fine,vec2(.035,-.999),101.4,.00032,t);
  train(ripples,fine,vec2(-.64,.77),142.5,.00017,t);
  water+=ripples*motion.w*(.14+audio.z*1.62+.43*audio.y);
  // Chain rule for the cross currents. These terms bend the reflections
  // with the waves instead of sliding highlights over the image.
  vec2 gradient=water.yz;
  gradient.x+=water.y*.295*cos(11.*q.x-1.6*t)-water.z*.245*sin(4.3*q.x-.9*t);
  gradient.y+=water.y*.296*cos(5.2*q.y+.7*t)-water.z*.159*sin(9.*q.y+1.3*t);
  water.yz=gradient*spin;

  // Outgoing shock fronts are launched at the point chosen at impact time.
  // Their wakes superimpose; there is no standing circular mode.
  vec3 base=water;
  impulse=0.;
  for(int i=0;i<5;i++){
    vec4 event=shocks[i];
    float age=event.x;
    vec2 radial=p-sources[i];
    float r=length(radial);
    float travel=age*style.y*(.72+event.z*.33);
    float d=r-.092-travel+base.x*.79;
    float envelope=event.y*gain*motion.y*exp(-age*1.46)*smoothstep(0.,.065,age);
    envelope*=1.-smoothstep(.88,1.52,age*style.y);
    float crest=exp(-310.*d*d);
    float tail=exp(-14.*sqrt(.00012+d*d));
    float echo=cos(68.*d);
    float detail=.009*motion.w*event.w;
    float wave=.060*crest+.038*echo*tail+detail*sin(108.*d)*crest;
    float delta=-620.*d*crest*(.060+detail*sin(108.*d))+detail*108.*cos(108.*d)*crest;
    delta-=.038*tail*(68.*sin(68.*d)+14.*d*inversesqrt(.00012+d*d)*echo);
    water+=envelope*vec3(wave,delta*(radial/max(r,.001)+.79*base.yz));
    impulse+=envelope*(crest+.3*tail);
  }
  float mask=mix(1.,smoothstep(.52,1.25,length((p-origin)/maskRadii)),protection);
  float relief=style.x*mask;
  float height=water.x*relief;
  slope=water.yz*relief;
  surface=vec3(p,height);
  vec2 projected=p+.075*p*height;
  gl_Position=vec4(2.*projected/aspect,-height,1.);
}
