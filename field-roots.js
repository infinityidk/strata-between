// The root stain belongs to the parcel. Reconstruct connected fibres only inside
// the observed root-bearing cells; isolated remnants have no above-ground crown.
const W=160, G=6.25, clamp=x=>Math.max(0,Math.min(1,x));
const layouts=new WeakMap();
function variation(i,salt) {
  let h=Math.imul(i+83,0x45d9f3b)^salt;
  h=Math.imul(h^h>>>16,0x45d9f3b);
  return ((h^h>>>16)>>>0)/4294967296;
}

function layout(world) {
  const saved=layouts.get(world);
  if(saved?.revision===world.revision)return saved;
  const occupied=new Set(),point=new Map(),trees=[];
  for(let i=0;i<world.cells.length;i++)if(world.cells[i]?.root && world.cells[i].material<4)occupied.add(i);
  const live=new Map((world.plants||[]).map(p=>[p.y*W+p.x,p]));
  // Begin at actual living crowns, then handle root material left by an
  // earlier plant whose crown has been buried or removed.
  for(const base of [...live.keys(),...occupied]) {
    if(point.has(base) || !occupied.has(base))continue;
    const crown=live.get(base);
    const edges=[],order=[],queue=[];
    function node(i,parent) {
      const x=i%W,y=Math.floor(i/W),v=variation(i,world.seed);
      const p={i,x:(x+.5+(v-.5)*.17)*G,y:(y+.50+(variation(i,75)-.5)*.13)*G,
        parent,distance:parent?parent.distance+Math.hypot(x-parent.i%W,y-Math.floor(parent.i/W)):0,
        length:0};
      point.set(i,p);queue.push(p);order.push(p);
      if(parent)edges.push(p);
      return p;
    }
    const start=node(base,null);
    for(let k=0;k<queue.length;k++) {
      const parent=queue[k],x=parent.i%W;
      for(const [dx,dy] of [[0,1],[-1,1],[1,1],[-1,0],[1,0],[0,-1],[-1,-1],[1,-1]]) {
        const i=parent.i+dy*W+dx;
        if(x+dx<0 || x+dx>=W || point.has(i) || !occupied.has(i))continue;
        node(i,parent);
      }
    }
    let length=1;
    for(let j=order.length-1;j>=0;j--) {
      const n=order[j];length=Math.max(length,n.distance);
      if(n.parent) {
        const span=n.length+n.distance-n.parent.distance;
        if(span>n.parent.length){n.parent.length=span;n.parent.main=n}
      }
    }
    trees.push({crown,start,order,edges,length});
  }
  const result={trees,occupied,revision:world.revision};layouts.set(world,result);return result;
}

function strand(ctx,a,b,width,t,light) {
  if(t<=0)return;
  const dx=b.x-a.x,dy=b.y-a.y;
  const before=a.parent??a, after=b.main??b;
  const c1={x:a.x+(b.x-before.x)*.18,y:a.y+(b.y-before.y)*.21};
  const c2={x:b.x-(after.x-a.x)*.18,y:b.y-(after.y-a.y)*.21};
  const lerp=(left,right)=>({x:left.x+(right.x-left.x)*t,y:left.y+(right.y-left.y)*t});
  const start=lerp(a,c1), mid=lerp(c1,c2), finish=lerp(c2,b);
  const c=lerp(start,mid), end=lerp(c,lerp(mid,finish));
  ctx.lineWidth=width;ctx.strokeStyle=light;
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.bezierCurveTo(start.x,start.y,c.x,c.y,end.x,end.y);ctx.stroke();
}

export function drawRootSystems(ctx,world,previousWorld,frame,progress) {
  const roots=layout(world);
  if(!roots.trees.length)return;
  const previous=previousWorld && frame?.type==='roots'?layout(previousWorld):null;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  for(const tree of roots.trees) {
    const {crown,start,order,edges,length}=tree;
    if(!crown) {
      for(const p of order) {
        const s=variation(p.i,93);
        ctx.strokeStyle=s>.55?'#70553c9e':'#d0a2708e';ctx.lineWidth=.65+s*.49;
        ctx.beginPath();ctx.moveTo(p.x-1.7*s,p.y-1.6);
        ctx.quadraticCurveTo(p.x+1,p.y-.3,p.x+1.2*s,p.y+1.45);ctx.stroke();
      }
      continue;
    }
    const growing=previous && frame.source && order.some(p=>p.i===frame.source.y*W+frame.source.x);
    const z=clamp((progress-.025)/.81);
    const reached=growing?length*(.34*z+.66*z*z*(3-2*z)):Infinity;
    ctx.save();ctx.beginPath();
    for(const p of order)ctx.rect(p.i%W*G-.65,Math.floor(p.i/W)*G-.65,G+1.3,G+1.3);
    ctx.clip();
    if(crown) {
      const origin={i:start.i,x:(crown.x+.5)*G,y:crown.y*G-.35};
      const t=growing && !previous.occupied.has(start.i)?clamp((z-.08)*9):1;
      strand(ctx,origin,start,2.6,t,'#765c3e');
      strand(ctx,origin,start,1.63,t,'#bb985f');
    }
    for(const p of edges) {
      const a=p.parent, established=previous?.occupied.has(a.i)&&previous.occupied.has(p.i);
      const t=established?1:clamp((reached-a.distance)/Math.max(.01,p.distance-a.distance));
      if(!t)continue;
      const diameter=.42+1.5*Math.sqrt(Math.min(1,(p.length+.35)/length));
      strand(ctx,a,p,diameter+.67,t,'#795d3e');
      strand(ctx,a,p,diameter,t,p.length>3?'#c6a369':'#b29368');
      if(t>.7 && variation(p.i,101)>.35) {
        const f=variation(p.i,444),sign=f<.5?-1:1;
        const end={i:p.i+314,x:p.x+sign*(.9+f*1.5),y:p.y+.74+f*1.03};
        strand(ctx,p,end,.50,clamp((t-.7)/.3),'#b79665');
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
