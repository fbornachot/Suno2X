uniform vec2 resolution, origin, maskRadii, crop, anchor;
uniform sampler2D cover;
uniform vec3 colorA, colorB, colorC, style;
uniform float time, seed, hit, protection, shine;
uniform int medium;
uniform vec4 audio, motion;
varying vec3 surface;
varying vec2 slope;
varying float impulse;

vec3 picture(vec2 uv) {
  return texture2D(cover,anchor+(uv-.5)*crop).rgb;
}
vec3 tintAt(float f) {
  return mix(mix(colorA,colorB,smoothstep(.04,.55,f)),colorC,smoothstep(.48,.96,f));
}
float strip(float x,float w) {return w*w/(x*x+w*w);}
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  vec2 aspect=resolution/min(resolution.x,resolution.y);
  vec2 p=(uv-.5)*aspect;
  float mask=mix(1.,smoothstep(.48,1.24,length((p-origin)/maskRadii)),protection);
  bool water=medium==0;
  bool metal=medium==2;
  float depth=motion.z*(water?.093:(metal?.137:.16));
  float level=style.z*(.44+.56*audio.w+.33*hit);
  vec3 n=normalize(vec3(-slope*(metal?1.27:1.),1.));
  vec3 light=reflect(vec3(0.,0.,-1.),n);
  vec3 ray=refract(vec3(0.,0.,-1.),n,water?.751:.656);
  float edge=clamp(1.-n.z,0.,1.);
  float strength=clamp(1.68*edge+.41*impulse,0.,1.);
  vec2 offset=ray.xy*depth/aspect;
  vec2 split=offset*(water?.005:(.033+.024*audio.z));
  vec2 sampleAt=uv+offset;
  vec3 original=picture(uv);
  vec3 transmitted=vec3(picture(sampleAt-split).r,picture(sampleAt).g,picture(sampleAt+split).b);
  float clock=time*.51+seed*1.73;
  float variation=.5+.5*sin(p.x*3.4+p.y*2.6+clock+light.x*2.45+surface.z*6.);
  vec3 tint=tintAt(variation);
  vec3 reverse=tintAt(1.-variation);

  // The cover itself is also the surrounding environment reflected in the film.
  vec2 mirror=uv+light.xy*depth*1.72/aspect;
  vec3 environment=texture2D(cover,anchor+(mirror-.5)*crop,2.1).rgb;
  float fresnel=.026+.974*pow(edge,3.);
  vec3 body=mix(transmitted,environment,min(1.,fresnel+.13*strength));
  float key=dot(light,normalize(vec3(-.57,.52,.65)));
  float band=light.y+.19*light.x+.12*sin(p.x*4.+clock);
  float highlights=strip(band-.64,.048)+.56*strip(light.x+.79,.037);
  float glint=pow(max(0.,key),68.);
  vec3 spec=mix(tint,vec3(1.),.43)*highlights+vec3(1.,.96,.89)*glint*2.;
  spec+=mix(reverse,vec3(1.),.28)*strip(band+.82,.036)*.65;
  vec3 result;
  if (metal) {
    // Broad dark/light studio panels give the metal its changing silhouette.
    float valley=smoothstep(-.45,.46,band);
    float foil=.08+.51*valley+.48*strip(band-.30,.15)+.43*strip(band+.54,.11);
    float luma=dot(environment,vec3(.2126,.7152,.0722));
    vec3 chrome=vec3(.88,.92,1.)*foil*(.22+.78*luma);
    chrome+=environment*.34+shine*tint*foil*.33;
    result=mix(body,chrome,.48+.41*strength);
    result+=spec*shine*level*(.21+.53*strength);
  }else if(water){
    // Concentrate the transmitted light where neighbouring rays converge.
    float divergence=dFdx(offset.x)*resolution.x+dFdy(offset.y)*resolution.y;
    float focus=clamp(-divergence,-.48,1.3);
    result=body*(1.+focus*.39-.27*strength);
    result+=shine*level*(spec*(.056+.48*strength)+tint*(.27*edge+.035*focus+.036));
  }else{
    result=body*(1.-.56*strength);
    result+=shine*level*(tint*(.045+.59*edge+.124*strength)+reverse*.27*edge*edge);
    result+=shine*spec*level*(.16+.65*strength);
    result+=shine*tint*transmitted*.36;
  }
  result+=shine*(tint+.09)*impulse*(.24+.32*hit);
  result*=1.+.17*hit;
  vec3 excess=max(result-.67,0.);
  result=min(result,.67)+.33*(1.-exp(-excess/.33));
  result=mix(original,result,mask);
  gl_FragColor=vec4(max(vec3(0.),result),1.);
  #include <colorspace_fragment>
}
