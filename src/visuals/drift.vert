uniform vec3 colorA,colorB,colorC;
uniform vec2 resolution;
uniform vec4 audio,flow;
uniform float time,hit,seed,powerFlow,glow;
uniform bool water,swirl;
attribute vec4 phase;
varying vec3 tint;
varying vec4 facet;
varying vec2 orient;
const float tau=6.283185307;
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
vec3 hue(float x){
  return mix(mix(colorA,colorB,smoothstep(.02,.53,x)),colorC,smoothstep(.49,.97,x));
}
// currents
void main(){
  vec2 aspect=resolution/min(resolution.x,resolution.y);
  float unit=min(resolution.x,resolution.y);
  float t=powerFlow*flow.y+seed*15.1;
  float lift=powerFlow*flow.x;
  vec3 randoms=fract(position+seed*vec3(.714,.426,.198));
  float a=randoms.x*tau;
  float speed=.6+.89*phase.y;
  float z=randoms.z;
  vec2 p;
  float size,flash,blur,tilt,angle;
  if(water){
    float side=phase.w<.5?-1.:1.;
    float twist=swirl?.89:.48;
    float fall=phase.x<.19?-.56:1.;
    float y=fract(randoms.y+fall*lift*speed*(swirl?.124:.082)/aspect.y);
    // Expand a denser bed of flakes into the upper water.
    float height=mix(y,y*y,.39);
    float up=(height-.5)*1.46;
    float theta=a+side*twist*t*(.73+.62*phase.z)+up*4.6;
    float radius=.12+.34*sqrt(phase.z);
    float strand=phase.x<(swirl?.70:.47)?1.:0.;
    radius=mix(radius,(.21+.095*phase.z)*(.91+.42*sin(up*5.+side+t*.72)),strand);
    theta+=strand*1.25*sin(theta+up*2.7+t*.41);
    float channel=side*.185+.09*sin(up*4.1+t*.48+side);
    p=vec2(channel+radius*cos(theta),up)*aspect;
    z=.5+radius*sin(theta)+.13*(z-.5);
    float edge=1.-smoothstep(.48,.72,abs(up));
    p.x+=.052*sin(6.9*up+z*2.+t*1.31)*edge;
    p.y+=.051*sin(2.*theta+.7*t)*edge;
    if(swirl&&strand>.5){
      p.x=aspect.x*(stream(up,t,side)+(.021+.075*phase.z)*cos(theta));
      z=.52+.3*sin(theta)+.19*(randoms.z-.5);
    }
    p=currents(p,aspect,t,z,false);
    p*=1.+(swirl?.105:.21)*(z-.5);
    // During the first beats the flakes lift out of a loose bed.
    float rise=smoothstep(.0,1.96+.62*phase.y,lift);
    p.y=mix((p.y+.5*aspect.y)*.27-.5*aspect.y,p.y,rise);
    // Tumble two axes independently. A specular return only occurs when
    // a facet faces one of the submerged lights and the viewer.
    angle=theta+tau*phase.x+side*t*speed*1.3;
    float tumble=phase.y*tau+t*(1.19+phase.z*1.93)+time*.64;
    tilt=abs(cos(tumble));
    float spec=abs(cos(tumble+.39*sin(angle)+.48*p.x));
    float spark=pow(spec,42.)*(.12+.88*pow(abs(sin(angle)),5.));
    flash=spark*(.82+2.6*audio.z+.88*hit);
    float f=.5+.4*p.x/aspect.x+.28*sin(.63*t+z*3.+p.y*2.);
    vec3 lamp=hue(f+.28*sin(phase.x*tau));
    vec3 rainbow=.5+.5*cos(vec3(0.,2.094,4.189)+phase.x*tau+sin(angle)*1.4);
    vec3 pigment=mix(lamp,rainbow*rainbow,phase.w>.8?.88:.23);
    float light=exp(-1.32*max(0.,p.y/aspect.y+.5))+.17;
    tint=(pigment+.07)*light*(.3+.68*tilt+1.45*flash);
    tint+=mix(pigment,vec3(1.),.63)*flash*.65;
    tint*=glow*(.61+.56*audio.w+.58*flow.z)*(.39+.9*z);
    blur=smoothstep(.23,.52,abs(z-.52));
    size=(.00186+.0030*phase.z*phase.z)*(.45+1.65*z*z);
    size*=1.+blur*.7+.31*min(1.,flash);
    tint*=.62+.38*rise;
    tint*=(1.-.61*blur)*(.67+.24*strand);
    tint*=1.-smoothstep(.59,.72,abs(up));
  }else{
    // Fine drifting plasma grains.
    p=(randoms.xy-.5)*1.54*aspect;
    p+=.16*vec2(sin(4.7*p.y+t*.87+z),cos(4.5*p.x+t*1.12+z));
    p=curl(p,vec2(.25*sin(t*.59),.31*cos(t*.43)),.79,3.*sin(t*.72+z));
    flash=pow(abs(sin(a+t*speed*1.81)),12.)*(.52+audio.z+hit);
    tint=(hue(phase.x)+.16)*(.15+flash)*glow*(.34+audio.w)*(.5+z);
    size=(.00056+.0025*pow(phase.z,7.))*(.81+flash);
    tilt=1.;angle=a;blur=.15;
  }
  facet=vec4(tilt,flash,blur,phase.w);
  orient=vec2(cos(angle),sin(angle));
  gl_Position=vec4(2.*p/aspect,0.,1.);
  gl_PointSize=clamp(unit*size*4.,3.,92.);
}
