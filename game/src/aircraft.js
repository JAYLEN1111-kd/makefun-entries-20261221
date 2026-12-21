import {add,axes,blend,clamp,dot,normal,shade,TAU} from './math.js'
import {exhaust,spill} from './exhaust.js'
import {surface} from './physics.js'
import {kits} from './aero.js'

const skin=0x8a9eb9,light=0xcad6dd,flap=0x647893,dark=0x283d56,seam=0x192841
const steel=0x58677e,duct=0x060c1c,amber=0xffac29
const lamp=[.41,.4,.82],sides=[-1,1]

// Match the Blender stations. Store static faces once in body coordinates.
const body=[],gear=[]
function loft(x,stations,count=20,mesh=body) {
  let last
  for(const [z,w,h,y,mat] of stations) {
    const ring=Array.from({length:count},(_,i)=>[x+w*Math.sin(TAU*i/count),y+h*Math.cos(TAU*i/count),z])
    if(last) for(let i=0;i<count;i++) {
      const j=(i+1)%count
      const c=Array.isArray(mat)?mat[i%mat.length]:mat
      mesh.push([c,[last[i],last[j],ring[j],ring[i]],mat===glass?2:1])
    }
    else mesh.push([mat,ring,1])
    last=ring
  }
  mesh.push([stations.at(-1)[4],last,1])
}
const glass=[0x62bde1,0xecffff,0x62cafe,0x327bae,0x14365b,0x101d34,0x0b1831,0x0b1831,0x0b1831,0x0b1831,
  0x0b1831,0x0b1831,0x0b1831,0x0b1831,0x0b1831,0x0d1931,0x14365b,0x245681,0x265a89,0x4a93c9]
loft(0,[[-4.58,.32,.21,0,dark],[-3.4,1.16,.52,.07,flap],[-1.6,1.36,.68,.09,skin],
  [.5,1.24,.73,.09,skin],[2.4,.78,.71,.08,skin],[3.78,.68,.62,.03,skin],
  [4.53,.57,.52,0,skin],[4.59,.56,.51,0,seam],[5.75,.35,.34,-.04,flap],[6.92,.012,.012,-.12,dark]])
loft(0,[[0,.27,.21,.72,dark],[.9,.53,.62,.74,dark],[1,.56,.67,.74,light],
  [1.7,.59,.78,.74,glass],[2.61,.56,.74,.74,glass],[2.68,.56,.73,.74,dark],
  [3.19,.5,.6,.71,glass],[3.96,.19,.16,.59,glass],[4.04,.08,.07,.55,dark]])

function foil(s,ribs,vertical=false,mesh=body) {
  const contour=[[0,0],[.21,.54],[.225,.56],[.55,1],[.91,.5],[1,0],[.5,-.77]]
  let last
  for(const [x,back,front,h,y,base] of ribs) {
    const rib=contour.map(([u,v])=>[s*(x+(vertical?v*h:0)),y+(vertical?0:v*h),back+(front-back)*u])
    if(last) for(let i=0;i<rib.length;i++) {
      const j=(i+1)%rib.length
      const mat=base===skin?[flap,seam,base,base,light,flap,flap][i]:base
      mesh.push([mat,[last[i],last[j],rib[j],rib[i]],1])
    }
    last=rib
  }
  mesh.push([dark,last,1])
}
// Individual planforms, control surfaces and tip stations for each wing.
const wings=kits.map((kit,i)=>{
  const mesh=[],tip=kit.span/2,back=[-2.92,-2.56,-2.32][i]
  const chord=[.87,1.48,2.12][i],front=back+chord
  const paint=[amber,0x20c6ff,0xff5129][i]
  for(const s of sides) {
    foil(s,[[.62,-2.18,3.76,.23,.03,skin],[1.65,-2.32,1.71,.19,.06,skin],
      [tip*.62,(back-2.32)/2,front*.5+1,.13,.08,skin],
      [tip-1.27,back+.15,front+.91,.1,.09,skin],
      [tip-1.15,back+.14,front+.83,.1,.09,paint],
      [tip-1.04,back+.13,front+.76,.095,.09,dark],
      [tip-.67,back+.08,front+.47,.08,.1,skin],[tip-.27,back+.04,front+.19,.07,.1,dark],
      [tip,back,front,.055,.1,paint]],false,mesh)
    if(i===1) foil(s,[[.79,1.96,3.89,.12,.31,skin],[3.3,1.26,2.17,.08,.45,skin],
      [3.74,1.13,1.84,.05,.48,paint]],false,mesh)
    if(i===2) foil(s,[[tip-.1,back,front,.09,.08,skin],[tip+.23,back-.25,front-.87,.07,1.15,skin],
      [tip+.29,back-.3,front-1,.04,1.45,paint]],true,mesh)
  }
  return {mesh,tip,back,front}
})
for(const s of sides) {
  foil(s,[[.96,-4.58,-2,.14,-.12,skin],[3.12,-5.48,-3.91,.083,-.22,skin],[3.51,-5.42,-4.29,.06,-.24,dark]])
  foil(s,[[1.1,-4.14,-.72,.13,.25,skin],[1.71,-4.58,-2.31,.09,1.49,skin],
    [1.82,-4.67,-2.61,.082,1.71,dark],[1.87,-4.71,-2.75,.08,1.81,amber],
    [2.07,-4.85,-3.28,.069,2.21,skin],
    [2.12,-4.89,-3.41,.065,2.31,amber],[2.26,-4.97,-3.85,.045,2.63,dark]],true)
  loft(s*.85,[[-5,.52,.52,-.05,duct],[-4.96,.61,.61,-.05,light],[-4.43,.69,.69,-.05,[dark,steel]],
    [-4.35,.7,.7,-.05,seam],[-4.04,.72,.72,-.05,steel],[-3.9,.73,.73,-.05,dark],
    [-3,.77,.74,-.05,flap],[-2.95,.77,.74,-.05,seam],[-1,.83,.8,-.05,skin],
    [1,.84,.63,-.13,skin],[2.1,.68,.5,-.21,flap],[2.14,.59,.41,-.21,light],[2.15,.56,.39,-.21,duct]])
  for(let i=0;i<6;i++) {
    const z=-.96+i*.146
    body.push([seam,[[.89,.715],[1.26,.65],[1.26,.65],[.89,.715]].map(([x,y],j)=>[s*x,y,z+(j>1?.06:0)])])
  }
}
for(const x of [-1.29,0,1.29]) {
  const z=x?-.82:3.1
  loft(x,[[z-.06,.055,.5,-.75,light],[z+.06,.055,.5,-.75,steel]],8,gear)
  loft(x,[[z-.28,.1,.12,-1.11,duct],[z-.16,.14,.255,-1.11,duct],
    [z+.16,.14,.255,-1.11,duct],[z+.28,.1,.12,-1.11,duct]],10,gear)
}

// Shared vertices and normals stay in body space. Rotate the light and
// camera once per frame and project each unique station only once.
function prepare(faces) {
  const cache=new Map()
  const facets=faces.map(([color,points,lit])=>{
    const poly=points.map(v=>{
      if(!cache.has(v)) cache.set(v,[0,0,0])
      return cache.get(v)
    })
    return {color,poly,n:lit?normal(...points):null,point:points[0],glass:lit===2}
  })
  return {facets,vertices:Array.from(cache)}
}
const fuselage=prepare(body),wheels=prepare(gear)
for(const wing of wings) wing.mesh=prepare(wing.mesh)

export function aircraft(r,p,time) {
  const origin=[p.x,p.y,p.z], basis=axes(p.yaw,p.pitch,p.bank)
  const [right,up,forward]=basis
  const world=([x,y,z])=>[
    origin[0]+right[0]*x+up[0]*y+forward[0]*z,
    origin[1]+right[1]*x+up[1]*y+forward[1]*z,
    origin[2]+right[2]*x+up[2]*y+forward[2]*z
  ]
  const {mesh,tip,back,front}=wings[kits.indexOf(p.kit)]
  const height=surface(p),alt=p.y-height
  if(alt<80) {
    const outline=[[0,6.92],[1,3.1],[tip,front],[tip,back],[2,-2.4],[3.51,-4.29],[3.51,-5.42],[1.4,-4.77],[0,-5]]
    for(const s of sides) {
      const shadow=([x,z])=>{
        const v=world([s*x,0,z])
        return [v[0]-alt*.46,height+.26,v[2]-alt*.51]
      }
      for(let i=1;i<outline.length;i++) r.face([shadow([0,-2.4]),shadow(outline[i-1]),shadow(outline[i])],0x061127,.56*(1-alt/80))
    }
  }
  if(alt<9) spill(r,p,world,height)
  r.depth.fill(0)
  const localEye=add(r.cam.eye,origin,-1)
  const eye=basis.map(v=>dot(v,localEye)),sun=basis.map(v=>dot(v,lamp))
  function material(c,point,n,glass) {
    if(!n) return c
    const x=eye[0]-point[0],y=eye[1]-point[1],z=eye[2]-point[2]
    const inv=1/Math.sqrt(x*x+y*y+z*z)
    const view=(x*n[0]+y*n[1]+z*n[2])*inv
    const diffuse=dot(n,sun)*Math.sign(view)
    const halfLength=Math.sqrt(2+2*(sun[0]*x+sun[1]*y+sun[2]*z)*inv)
    const highlight=clamp((diffuse+Math.abs(view))/halfLength)
    const rim=(1-Math.abs(view))**3
    const ao=point[1]<.18&&Math.abs(point[0])<.86?.76:1
    const h4=highlight*highlight*highlight*highlight,h16=h4*h4*h4*h4
    if(glass) return blend(c,0xfff9e4,clamp(h16*h16+rim*.74))
    const metal=c===skin||c===light||c===steel
    c=shade(c,ao*(.71+diffuse*.66))
    if(metal&&r.high) {
      // Cool reflected sky and a narrow warm specular lobe on bare metal.
      c=blend(c,0x81c6ff,.17*(1-Math.abs(diffuse)))
      c=blend(c,0xfff6d8,clamp(.64*h16+.18*h4))
    }
    c=blend(c,0x9cdfff,.32*rim)
    c=blend(c,0xffdfa4,clamp(.65*h16*h16+.22*rim))
    if(point[2]<-3) {
      const hot=(p.burning?.58:p.throttle**2*.16)*clamp((-point[2]-3)*.52)
      c=blend(c,0xff692c,hot/(1+point[1]**2+(Math.abs(point[0])-.85)**2))
    }
    return c
  }
  let top=r.height,bottom=0,left=r.width,rightEdge=0
  function drawMesh({vertices,facets}) {
    const {f,cx,cy,right,up,forward,eye}=r.cam
    for(let i=0;i<vertices.length;i++) {
      const v=vertices[i][0],screen=vertices[i][1]
      const a=origin[0]-eye[0]+v[0]*basis[0][0]+v[1]*basis[1][0]+v[2]*basis[2][0]
      const b=origin[1]-eye[1]+v[0]*basis[0][1]+v[1]*basis[1][1]+v[2]*basis[2][1]
      const c=origin[2]-eye[2]+v[0]*basis[0][2]+v[1]*basis[1][2]+v[2]*basis[2][2]
      screen[2]=1/(a*forward[0]+b*forward[1]+c*forward[2])
      screen[0]=cx+f*(a*right[0]+b*right[1]+c*right[2])*screen[2]
      screen[1]=cy-f*(a*up[0]+b*up[1]+c*up[2])*screen[2]
      top=Math.min(top,screen[1])
      bottom=Math.max(bottom,screen[1])
      left=Math.min(left,screen[0])
      rightEdge=Math.max(rightEdge,screen[0])
    }
    for(let i=0;i<facets.length;i++) {
      const {color,poly,n,point,glass}=facets[i]
      const c=material(color,point,n,glass)
      for(let j=2;j<poly.length;j++) r.solid(poly[0],poly[j-1],poly[j],c)
    }
  }
  function draw(c,points) {
    r.face(points.map(world),material(c,points[0],normal(...points),false))
  }
  drawMesh(fuselage)
  drawMesh(mesh)
  for(const side of sides) {
    const depth=p.kit.flap*(p.flaps?1.45:.62)
    const outer=side*(tip-.89),inner=side*1.75
    const drop=p.flaps?depth*.72:0
    draw(p.flaps?light:flap,[[inner,.065,-2.22],[outer,.1,back+.19],
      [outer,.075-drop,back-depth*.65],[inner,.04-drop,-2.35-depth]],1)
    if(p.brake&&p.phase==='air') draw(amber,[[side*.65,.82,-1],[side*1.35,.71,-1],
      [side*1.35,1.42,-2.2],[side*.65,1.52,-2.2]],1)
  }
  if(p.gear) drawMesh(wheels)
  if(r.high&&r.live) softenEdges(r,left,top,rightEdge,bottom)
  for(const side of sides) {
    // Convect two helical streams of particles aft along the relative wind.
    const load=clamp(.64*Math.abs(p.cl)+.29*Math.abs(p.g-1)+.26*Math.abs(p.bank))
    const tipZ=(back+front)/2
    if(p.phase==='air'&&p.mode!=='title'&&load>.07) {
      const count=Math.ceil((12+38*load)*r.detail)
      const path=(t,width=0)=>{
        const a=t*14-time*8
        return world([side*(tip-.02+t*(.3+.26*Math.cos(a)))+width-p.beta*13*t+p.bank*t*t,
          .12+t*(13*(p.aoa-.065)+.25*Math.sin(a))-.9*t*t,tipZ-13*t])
      }
      for(let i=0;i<count;i++) {
        const a=i/count,b=(i+1)/count
        for(const size of [.37,.092]) {
          const u=size*(.24+a),v=size*(.24+b)
          r.face([path(a,-u),path(a,u),path(b,v),path(b,-v)],0xe7ffff,(1-a)*load*(size>.1?.31:.85))
        }
        const t=(i+(time*p.speed*count/13)%1)/count
        const [x,y,d]=r.cam.project(path(t,Math.sin(i*53)*t*.21))
        if(d>0) r.disc(x,y,r.height*(.0009+.002*t)*load,0xffffff,(1-t)*.83*load)
      }
    }
    exhaust(r,p,world,side)
    const [x,y]=r.cam.project(world([side*tip,.13,tipZ]))
    r.glow(x,y,r.cam.f*.027,side<0?0xff2300:0x00ffa3,.9)
    r.disc(x,y,r.cam.f*.0034,0xffffff)
  }
}


// Only the airframe has written depth since the foreground clear. Soften
// its silhouette without filtering lettering, terrain textures or panel lines.
function softenEdges({width:w,height:h,pixels,depth},left,top,right,bottom) {
  const y0=Math.max(1,Math.floor(top))
  const y1=Math.min(h-1,Math.ceil(bottom))
  const x0=Math.max(1,Math.floor(left))
  const x1=Math.min(w-1,Math.ceil(right))
  for(let y=y0;y<y1;y++) {
    for(let i=y*w+x0,end=y*w+x1;i<end;i++) {
      if(!depth[i]) continue
      if(!depth[i-1]) soften(pixels,i,i-1)
      if(!depth[i+1]) soften(pixels,i,i+1)
      if(!depth[i-w]) soften(pixels,i,i-w)
      if(!depth[i+w]) soften(pixels,i,i+w)
    }
  }
}
function soften(pixels,a,b) {
  const c=pixels[a]
  pixels[a]=blend(c,pixels[b],.17)
  pixels[b]=blend(pixels[b],c,.17)
}
