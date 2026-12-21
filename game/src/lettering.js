import {Raster} from './raster.js'
import {blend} from './math.js'

// Single-line cockpit alphabet on a 6 by 9 drafting grid. Spaces lift the pen.
const glyphs={
 A:'090220406269 0565',B:'09005061725303 035364685909',
 C:'6150100108195968',D:'09004062674909',E:'60000969 0454',F:'090060 0454',
 G:'61501001081959686434',H:'0009 6069 0464',I:'103050 3039 1959',
 J:'106068591908',K:'0009 6005 2469',L:'000969',M:'0900346069',
 N:'09006960',O:'100108195968615010',P:'09005061635404',
 Q:'100108194966615010 3569',R:'09005061635404 3469',
 S:'615010010314546568591908',T:'0060 3039',U:'000819596860',
 V:'00293960',W:'0019345960',X:'0069 0960',Y:'003460 3439',Z:'00600969',
 0:'100108195968615010',1:'123039 1959',2:'01105061635415060969',3:'005061635424 5465685909',
 4:'5059 40060666',5:'6000045465685909',6:'50100208195968655404',
 7:'006029',8:'140301105061635414 1405081959686554',9:'09596861501001031464',
 '-':'1454','+':'0464 3137','/':'0960','<':'501459','>':'105419',
 '.':'3839',':':'3233 3738','!':'3035 3839','%':'0960 0011 5869','°':'1001031424232110',
 '?':'01105061634435 3839'
}
const paths={}
for(const [key,value] of Object.entries(glyphs)) {
  paths[key]=value.split(' ').map(line=>line.match(/../g).map(pair=>[+pair[0],+pair[1]]))
}
const width=c=>c===' '?4.6:'.:!'.includes(c)?4:8.8

// Live frames lack the 2x sampling of menus and captures. Cache small
// glyphs as coverage masks so diagonals survive the lowest quality tier.
function smallGlyph(r,c,x,y,h,col,weight,italic) {
  if(!paths[c]) return
  const cache=r.glyphs??=new Map()
  const key=c+' '+h+' '+weight+' '+italic
  let mask=cache.get(key)
  const size=Math.ceil(h)+4
  if(!mask) {
    const tmp=new Raster(size*4,size*4)
    label(tmp,c,8,size*2,4*h,255,'left',Math.max(weight,11/h),italic)
    mask=[]
    for(let j=0;j<size;j++) for(let i=0;i<size;i++) {
      let sum=0
      for(let b=0;b<4;b++) for(let a=0;a<4;a++)
        sum+=tmp.pixels[(4*j+b)*tmp.width+4*i+a]
      if(sum) mask.push(i,j,Math.min(1,sum/3600))
    }
    cache.set(key,mask)
  }
  const left=Math.round(x)-2,top=Math.round(y-size/2)
  for(let i=0;i<mask.length;i+=3) {
    const u=left+mask[i],v=top+mask[i+1]
    if(u<0||v<0||u>=r.width||v>=r.height) continue
    const index=v*r.width+u
    r.pixels[index]=blend(r.pixels[index],col,mask[i+2])
  }
}

export function label(r,text,x,y,h,col,align='left',weight=1.55,italic=0,spacing=1) {
  const s=h/10.6, thick=Math.max(1,s*weight)
  const str=String(text).toUpperCase()
  const length=Array.from(str).reduce((w,c)=>w+width(c)*s*spacing,0)-s*2
  x-=align==='center'?length*.5:align==='right'?length:0
  const top=y-4.5*s
  for(const c of str) {
    if(r.live&&h<=20) {
      smallGlyph(r,c,x,y,h,col,weight,italic)
      x+=width(c)*s*spacing
      continue
    }
    const ox=x+(width(c)<4.5?-1.8:.8)*s
    for(const path of paths[c]||[]) {
      let last
      for(const [u,v] of path) {
        const px=ox+(u+italic*(4.5-v))*s, py=top+v*s
        if(last) r.line(last[0],last[1],px,py,thick,col)
        r.rect(px-thick*.5,py-thick*.5,thick,thick,col)
        last=[px,py]
      }
    }
    x+=width(c)*s*spacing
  }
}
