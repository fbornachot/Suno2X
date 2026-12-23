mat2 rotateWater(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
// Distance to the eddy centre is preserved. Unwinding both rotations
// in reverse order lets the light shafts follow the same moving water.
vec2 curl(vec2 p,vec2 origin,float radius,float turn){
  vec2 d=(p-origin)/radius;
  float w=max(0.,1.-dot(d,d));
  return origin+rotateWater(turn*w*w)*(p-origin);
}
vec2 currents(vec2 p,vec2 aspect,float t,float z,bool inverseFlow){
  vec2 a=aspect*vec2(-.18+.1*sin(t*.71),-.18+.11*cos(t*.62));
  vec2 b=aspect*vec2(.17+.11*cos(.79*t),.17+.08*sin(.88*t));
  float power=swirl?1.:.28;
  float left=power*(6.72+3.46*sin(t*.85+.42*z));
  float right=power*(-6.34-3.23*sin(t*.72+.42*z+1.6));
  if(inverseFlow)return curl(curl(p,b,.61,-right),a,.59,-left);
  return curl(curl(p,a,.59,left),b,.61,right);
}
float stream(float y,float t,float side){
  return side*.16+.12*sin(y*5.+t*.67+side*2.7)+.043*sin(9.*y-.52*t);
}
