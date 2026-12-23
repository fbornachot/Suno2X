varying vec3 tint;
varying vec4 facet;
varying vec2 orient;
uniform bool water;
void main(){
  vec2 st=(gl_PointCoord-.5)*4.;
  vec2 q=vec2(dot(st,orient),dot(st,vec2(-orient.y,orient.x)));
  float r2=dot(q,q);
  float flash=facet.y;
  float soft=facet.z;
  float squash=water?mix(.12,.79,facet.x):1.;
  vec2 f=abs(q)/vec2(1.,squash);
  float d=water?max(f.y,.866*f.x+.5*f.y):length(f);
  float edge=.13+.63*soft;
  float disc=1.-smoothstep(.48-edge,.48+edge,d);
  float alpha=disc+.17*exp(-2.2*r2);
  if(water)alpha+=soft*.17*exp(-22.*(d-.62)*(d-.62));
  float star=exp(-abs(st.x*st.y)*13.)*exp(-1.03*r2);
  alpha+=flash*(.11*star+.05*exp(-r2));
  gl_FragColor=vec4(tint*alpha,1.);
}
