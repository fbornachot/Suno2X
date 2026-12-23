uniform sampler2D cover;
uniform vec2 resolution, crop, anchor;
uniform vec3 colorA, colorB, colorC;
varying vec3 vNormal;
varying float opacity,hue;
void main(){
  vec3 n=normalize(vNormal);
  vec2 uv=gl_FragCoord.xy/resolution;
  vec3 refraction=texture2D(cover,anchor+crop*(uv-.5-.05*n.xy)).rgb;
  vec3 dye=mix(colorA,colorC,hue);
  float spec=pow(max(0.,dot(n,normalize(vec3(-.6,.6,.54)))),16.);
  vec3 col=.54*refraction+.17*dye+(dye+.23)*pow(1.-n.z,1.8)+spec*1.4;
  gl_FragColor=vec4(col,opacity);
  #include <colorspace_fragment>
}
