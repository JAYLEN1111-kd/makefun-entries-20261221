export const TAU = Math.PI * 2
export const clamp = (x, low=0, high=1) => Math.max(low, Math.min(high, x))
export const mix = (a,b,t) => a + (b-a)*t
export const wrap = a => Math.atan2(Math.sin(a),Math.cos(a))
export function smooth(a,b,x) {
  const t = clamp((x-a)/(b-a))
  return t*t*(3-2*t)
}
export function randomSource(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}
export function color(r,g,b) {
  return (clamp(r,0,255)<<16) | (clamp(g,0,255)<<8) | clamp(b,0,255)|0
}
export function shade(c,f) {
  return color((c>>16)*f, ((c>>8)&255)*f, (c&255)*f)
}
export function blend(a,b,t) {
  const k = 256*t|0
  const rb = (a&0xff00ff)*(256-k) + (b&0xff00ff)*k
  const g = (a&0xff00)*(256-k) + (b&0xff00)*k
  return ((rb>>>8)&0xff00ff) | ((g>>>8)&0xff00)
}
export const add = (a,b,s=1) => [a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]]
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export function normal(a,b,c) {
  const [x,y,z] = add(b,a,-1), [u,v,w] = add(c,a,-1)
  const n = [y*w-z*v,z*u-x*w,x*v-y*u]
  return n.map(x=>x/(Math.sqrt(dot(n,n))||1))
}
// Local axes in east, up, north coordinates. Positive bank lowers the right wing.
export function axes(yaw,pitch,bank) {
  const s=Math.sin(yaw), c=Math.cos(yaw), h=Math.sin(pitch), k=Math.cos(pitch)
  const r=Math.cos(bank), t=Math.sin(bank)
  return [[c*r+s*h*t,-k*t,-s*r+c*h*t],[c*t-s*h*r,k*r,-s*t-c*h*r],[s*k,h,c*k]]
}
export function transform(basis,origin,[x,y,z]) {
  return add(add(add(origin,basis[0],x),basis[1],y),basis[2],z)
}
