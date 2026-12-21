import {Mesh} from './raster.js'
import {blend,clamp,mix,normal,randomSource,shade,smooth} from './math.js'

const {abs,sin,cos,floor,max,min}=Math
const random=randomSource(1091)
const table=Float32Array.from({length:4096},random)
function noise(x,z,scale) {
  x/=scale
  z/=scale
  const i=floor(x), j=floor(z), n=i+71*j
  return mix(mix(table[n&4095],table[n+1&4095],x-i),
             mix(table[n+71&4095],table[n+72&4095],x-i),z-j)
}

export const strips=[-480,4560]
export const length=768
export const river = z => -320+105*sin(z/253)+565*smooth(500,1600,z)-500*smooth(2800,4150,z)
export const lake = z => 60+22*cos(z/161)+254*smooth(500,1730,z)*smooth(3500,2400,z)
const bank = (x,z) => abs(x-river(z))-lake(z)
export const atAirport = (x,z,margin=0) => abs(x)<64+margin&&strips.some(s=>z>s-96-margin&&z<s+length+96+margin)

function elevation(x,z) {
  const edge=max(abs(x+120*sin(z/500))-420,abs(z-2200)-3300)
  const relief=noise(x,z,449)*.69+noise(x,z,175)*.24+noise(x,z,70)*.13+noise(x,z,32)*.07
  const ridge=smooth(-20,1630,edge)*(12+966*relief)*mix(1,.52,smooth(5500,6700,z)) + max(0,1110-Math.hypot(x+460,z-6650)*.91)*(.56+.87*relief)
  const hills= smooth(-330,500,edge)*max(0,relief-.34)*380
  const base=11+noise(x,z,270)*14+noise(x,z,56)*3+hills+ridge
  const shore=bank(x,z)+12*sin(z/40+x/70)
  const land=mix(-8,base,smooth(-26,58,shore+max(0,edge)*.25))
  const flat=1-smooth(120,216,max(abs(x),min(abs(z-strips[0]-384),abs(z-strips[1]-384))-384))
  return mix(land,16,flat)
}

// The collision surface uses the same two triangles as each visible grid cell.
export function ground(x,z) {
  const a=floor(x/24)*24,b=floor(z/24)*24,u=(x-a)/24,v=(z-b)/24
  const y=elevation(a,b),p=elevation(a+24,b),q=elevation(a,b+24)
  return u+v<1?y+(p-y)*u+(q-y)*v:elevation(a+24,b+24)*(u+v-1)+p*(1-v)+q*(1-u)
}
const crops=[0xd8bf68,0x98bb56,0xe7ad52,0x81b951,0x65aa68,0xbec658,0xcd9444,0x94c561,0x669d46]
function field(x,z) {
  const i=floor(x/120),j=floor((z+48*(i%3))/96)
  return crops[floor(table[(i*157+j*17)&4095]*crops.length)]
}
function terrainColor(a,b,c) {
  const x=(a[0]+b[0]+c[0])/3,y=(a[1]+b[1]+c[1])/3,z=(a[2]+b[2]+c[2])/3
  const n=normal(a,b,c)
  const light=(n[0]*.41+n[1]*.38+n[2]*.84)*Math.sign(n[1])
  const slope=abs(n[1])
  const patch=noise(x,z,140)
  let col=blend(0x155955,0xbec753,clamp(1.48*patch-.14))
  if(y<40&&slope>.965&&bank(x,z)>48&&abs(x)<510) col=field(x,z)
  if(atAirport(x,z,26)) col=floor(z/48)%2?0x95bc52:0x87b24c
  if(y<6) col=0xe6d798
  if(y>228||slope<.77) {
    const rock=blend(0x273455,0xc49477,clamp(.44+light*.52))
    col=blend(col,rock,max(smooth(152,330,y),smooth(.79,.57,slope)))
    if(y>428+sin(z/243)*49+130*patch-156*slope && slope>.46)
      col=blend(0x81afdb,0xfff3dd,clamp(.57+light*.92))
  }
  // Static terrain receives hill shadows and cooler skylight in creases.
  const obstruction=max(0,(elevation(x+33,z+72)-y-22)/45,(elevation(x+122,z+268)-y-82)/90)
  const cloud=.45*smooth(.36,.78,noise(x+400,z,410))
  const hollow=clamp((elevation(x-44,z-60)+elevation(x+48,z+68)-2*y)/62)
  const occlusion=clamp(.65*obstruction+cloud+.23*hollow)
  const direct=shade(col,.89+light*.45+noise(x,z,14)*.09)
  return blend(direct,blend(shade(col,.44),0x1c416b,.49),occlusion)
}
function grid(lo,hi) {
  const values=[]
  for(let x=lo;x<=hi;x+=24) values.push(x)
  for(let k=1;k<=55;k++) {
    const d=k*36+floor(k*k*1.6)
    values.unshift(lo-d)
    values.push(hi+d)
  }
  return values
}
export function landscape() {
  const xs=grid(-648,648), zs=grid(-768,5712)
  const points=xs.map(x=>zs.map(z=>[x,elevation(x,z),z]))
  const tiles=[]
  for(let i=0;i<xs.length-1;i+=12) for(let j=0;j<zs.length-1;j+=12) {
    const m=new Mesh()
    for(let u=i;u<min(i+12,xs.length-1);u++) for(let v=j;v<min(j+12,zs.length-1);v++) {
      const a=points[u][v], b=points[u+1][v], c=points[u][v+1], d=points[u+1][v+1]
      m.face(terrainColor(a,b,c),a,b,c)
      m.face(terrainColor(d,c,b),d,c,b)
    }
    // Retain every edge vertex so switching detail cannot open gaps between tiles.
    const far=new Mesh()
    const right=min(i+12,xs.length-1), end=min(j+12,zs.length-1)
    for(let u=i;u<right;u+=4) for(let v=j;v<end;v+=4) {
      const a=min(u+4,right),b=min(v+4,end)
      const center=points[floor((a+u)/2)][floor((b+v)/2)]
      const border=[]
      for(let x=u;x<a;x+=v===j?1:4) border.push(points[x][v])
      for(let z=v;z<b;z+=a===right?1:4) border.push(points[a][z])
      for(let x=a;x>u;x-=b===end?1:4) border.push(points[x][b])
      for(let z=b;z>v;z-=u===i?1:4) border.push(points[u][z])
      border.push(border[0])
      for(let k=1;k<border.length;k++) {
        const p=border[k-1],q=border[k]
        if(center!==p&&center!==q) far.face(terrainColor(center,p,q),center,p,q)
      }
    }
    m.terrain=far.terrain=true
    m.far=far.finish()
    tiles.push(m.finish())
  }
  return tiles
}
