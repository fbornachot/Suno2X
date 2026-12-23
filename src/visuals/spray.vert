#ifdef SURFACE_V2
uniform vec2 sources[5], maskRadii;
uniform vec4 motion;
#endif
uniform vec2 resolution, origin;
uniform float time, seed, gain, protection;
uniform vec3 style;
uniform vec4 shocks[5];
attribute vec4 scatter;
varying vec3 vNormal;
varying float opacity;
varying float hue;
void main(){
  int group=int(scatter.w*4.);
  vec4 event=shocks[group];
  float age=event.x*style.y;
  float launch=time-event.x;
  float a=6.283185*scatter.x+seed*3.1+sin(launch*3.2);
  float strength=event.y*gain*style.z;
  float visible=smoothstep(.02,.12,age)*(1.-smoothstep(.26,.86,age));
  float velocity=.38+.84*scatter.y+.15*event.w;
  vec2 dir=vec2(cos(a),sin(a));
  vec2 center=origin+dir*(.192+age*velocity);
  #ifdef SURFACE_V2
    center+=sources[group]-origin;
    strength*=motion.y;
  #endif
  center.y-=.53*age*age;
  float size=(.0017+.014*pow(scatter.z,7.))*min(1.6,strength)*visible;
  float mask=mix(1.,smoothstep(.155,.28,length(center-origin)),protection);
  #ifdef SURFACE_V2
    mask=mix(1.,smoothstep(.48,1.24,length((center-origin)/maskRadii)),protection);
  #endif
  vec2 axis=vec2(-dir.y,dir.x);
  float stretch=1.+1.4*exp(-age*5.)*velocity;
  vec2 world=center+size*mask*(dir*position.x*stretch+axis*position.y);
  vNormal=vec3(dir*normal.x/stretch+axis*normal.y,normal.z);
  hue=scatter.x;
  opacity=mask*visible*min(1.,strength*1.6);
  gl_Position=vec4(world*2.*min(resolution.x,resolution.y)/resolution,-.4-size*position.z,1.);
}
