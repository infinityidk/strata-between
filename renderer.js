import {grainClass,isLaminaCell} from './model.js';
import {drawWeather,drawPlants} from './field-life.js';
import {drawRootSystems} from './field-roots.js';

// The illustration and all field observations share the model's coordinate system.
const W = 160, H = 80, WIDTH = 1000, HEIGHT = 500;
const G = WIDTH / W;
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

const soils = {
  guangzhou: [[82, 66, 47], [181, 135, 82], [164, 97, 67], [132, 101, 79]],
  shimian: [[86, 71, 51], [163, 105, 78], [186, 157, 116], [138, 129, 109]],
  terrace: [[82, 69, 49], [158, 111, 73], [192, 149, 97], [140, 110, 82]],
};

export function materialColors(world) {
  return (soils[world?.siteId] || soils.terrace).map(channels =>
    '#' + channels.map(channel => channel.toString(16).padStart(2,'0')).join(''));
}

function hash(x, y, seed = 0) {
  let h = Math.imul(x + 13491, 1597334677) ^ Math.imul(y + 97067, 3812015801) ^ seed;
  h = Math.imul(h ^ h >>> 16, 2246822507);
  return ((h ^ h >>> 13) >>> 0) / 4294967296;
}

function seedNumber(input) {
  if (typeof input === 'number') return input | 0;
  return Array.from(String(input)).reduce((s, c) => Math.imul(s, 31) + c.charCodeAt(0) | 0, 91);
}

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let z = Math.imul(s ^ s >>> 15, 1 | s);
    z ^= z + Math.imul(z ^ z >>> 7, 61 | z);
    return ((z ^ z >>> 14) >>> 0) / 4294967296;
  };
}

function makeLayer() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  return canvas;
}

function path(ctx, points, fill, stroke = '', lineWidth = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

function ellipse(ctx, x, y, rx, ry, color, angle = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(.05, rx), Math.max(.05, ry), angle, 0, TAU);
  ctx.fill();
}

function noise(x, seed) {
  const n = Math.floor(x);
  const f = x - n, smooth = f * f * (3 - 2 * f);
  return hash(n, 0, seed) * (1 - smooth) + hash(n + 1, 0, seed) * smooth;
}

function tree(ctx, x, y, height, seed, muted = false) {
  const r = random(seed);
  const leaf = muted ? ['#727c63', '#78836a', '#839071', '#919978'] :
    ['#374b3d', '#445b43', '#51674b', '#62764f', '#788457'];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height / 56, height / 56);
  const angle = r() * .21 - .1;
  ctx.rotate(angle);
  const clumps = [];
  const branch = (bx, by, len, dir, width, depth) => {
    const ex = bx + Math.cos(dir) * len, ey = by + Math.sin(dir) * len;
    ctx.lineCap = 'round';
    path(ctx, [[bx, by], [ex, ey]], '', muted ? '#697360' : '#514c38', width);
    if (depth === 0) {
      clumps.push([ex, ey, 4 + r() * 3.5]);
      return;
    }
    branch(ex, ey, len * (.64 + r() * .11), dir - (.25 + r() * .64), width * .65, depth - 1);
    branch(ex, ey, len * (.65 + r() * .14), dir + (.24 + r() * .66), width * .68, depth - 1);
  };
  branch(0, 0, 14, -1.58, 3.1, 4);
  branch(-.3, -7, 12, -2.14, 1.6, 3);
  branch(.5, -10, 10, -1.06, 1.6, 3);
  clumps.sort((a,b) => a[1]-b[1]);
  for (const [cx, cy, rad] of clumps) {
    const shade = Math.floor(r() * (leaf.length-1));
    ellipse(ctx, cx, cy, rad, rad * .66, leaf[shade], r() * .28 - .14);
    for (let j=0; j<9; j++) {
      const theta = r() * TAU;
      const px = cx + Math.cos(theta) * rad * .92, py = cy + Math.sin(theta) * rad * .61;
      ellipse(ctx, px, py, 1.7, 1.05, leaf[clamp(shade + (py < cy ? 1 : 0), 0, leaf.length-1)], r()-.5);
    }
  }
  ctx.restore();
}

function makeSky(world) {
  const line=world.initialSurface || Array(W).fill(26);
  return {horizonY:line.reduce((sum,n)=>sum+n,0)/line.length*G};
}

const panorama=new Image();
panorama.src='./assets/river-valley.webp';

function landscape(ctx,scene,view,stage,phase,seed) {
  const {left,right,top,bottom}=view, width=right-left, datum=scene.horizonY;
  const active=stage!=='day';
  // Seal starts in daylight and completes one day. Later stages each carry
  // a whole cycle, so lighting at either side of a scene boundary agrees.
  const steadyDaylight=stage==='roots';
  const angle=steadyDaylight?2.21:['wind','runoff','overbank'].includes(stage)?
    2.21-.06*Math.sin(Math.PI*phase):2.21+(active?phase*TAU:0);
  const altitude=Math.sin(angle), day=clamp((altitude+.20)/.70);
  const twilight=clamp(1-Math.abs(altitude+.02)/.46);
  const topColor=mixColor(mixColor([35,55,74],[116,166,177],day),[157,149,147],twilight*.65);
  const middle=mixColor(mixColor([70,88,99],[181,204,194],day),[217,174,142],twilight*.72);
  const low=mixColor(mixColor([91,103,106],[242,222,173],day),[245,186,128],twilight*.88);
  const paint=a=>'rgb('+a.join(',')+')';
  const grad=ctx.createLinearGradient(0,top,0,datum+4);
  grad.addColorStop(0,paint(topColor));grad.addColorStop(.64,paint(middle));grad.addColorStop(1,paint(low));
  ctx.fillStyle=grad;ctx.fillRect(left,top,width,bottom-top);
  const air=Math.max(40,datum-top);
  if(panorama.naturalWidth) {
    const landBottom=datum+37, height=landBottom-top;
    const crop=Math.min(panorama.naturalWidth,panorama.naturalHeight*width/height);
    ctx.globalAlpha=.95*day;
    ctx.drawImage(panorama,(panorama.naturalWidth-crop)/2,0,crop,panorama.naturalHeight,
      left,top,width,height);
    ctx.globalAlpha=1;
  }
  if(day<.58) {
    ctx.globalAlpha=(.58-day)*1.3;
    for(let i=0;i<83;i++) {
      const x=left+hash(i,31,seed)*width,y=top+hash(i,15,seed)*air*.82, s=.34+hash(i,12,seed)*.69;
      ellipse(ctx,x,y,s,s,'#fff0c8');
    }
    ctx.globalAlpha=1;
  }
  const px=left+width*(.5-.375*Math.cos(angle)), py=datum-air*.86*altitude;
  if(altitude>-.1) {
    const rad=clamp(air*.075,7,17);
    const halo=ctx.createRadialGradient(px,py,rad*.44,px,py,rad*5.8);
    halo.addColorStop(0,'rgba(255,224,157,.78)');halo.addColorStop(.42,'rgba(255,224,160,.21)');halo.addColorStop(1,'rgba(255,224,160,0)');
    ctx.fillStyle=halo;ctx.fillRect(px-rad*6,py-rad*6,rad*12,rad*12);
    ellipse(ctx,px,py,rad,rad,paint(mixColor([255,239,192],[251,191,124],twilight)));
  }
  if(altitude<.02) {
    const mx=left+width*(.5+.375*Math.cos(angle)),my=datum+air*.85*altitude;
    const rad=clamp(air*.047,5,10);
    ellipse(ctx,mx,my,rad,rad,'#e0debc');
    ellipse(ctx,mx+rad*.27,my+rad*.23,rad*.16,rad*.1,'#c5c8b1');
  }
  return {night:1-day,twilight};
}

function surfaceLine(world) {
  const tops=new Int16Array(W);
  for(let x=0;x<W;x++) {
    let y=0; while(y<H && !world.cells[y*W+x]) y++;
    tops[x]=y;
  }
  return tops;
}

function texture(seed) {
  // A tiling grain table and two smooth fields are reused on every terrain redraw.
  const table=new Float32Array(256*256), r=random(seed+838);
  for(let i=0;i<table.length;i++) table[i]=r();
  const sample=(x,y)=>table[((y&255)<<8)|(x&255)];
  function field(x,y) {
    const ix=Math.floor(x), iy=Math.floor(y);
    let fx=x-ix, fy=y-iy; fx=fx*fx*(3-2*fx); fy=fy*fy*(3-2*fy);
    return (sample(ix,iy)*(1-fx)+sample(ix+1,iy)*fx)*(1-fy)+(sample(ix,iy+1)*(1-fx)+sample(ix+1,iy+1)*fx)*fy;
  }
  const values=new Int16Array(WIDTH*HEIGHT);
  const ochre=new Int8Array(WIDTH*HEIGHT);
  for(let y=0;y<HEIGHT;y++) for(let x=0;x<WIDTH;x++) {
    const idx=y*WIDTH+x, speck=sample(x,y);
    const drift=field(x/82,y/90)*7.4 + field(x/29,y/38)*3.8;
    const smooth=field(x/48, y/31)*.58+field(x/15,y/8)*.42;
    const streak=field(x/22+4,(y+drift)*.58);
    const grains=(speck-.5)*11+(sample(x>>1,y>>1)-.5)*5;
    values[idx]=Math.round((smooth-.50)*29 + (streak-.5)*8 + grains);
    ochre[idx]=Math.round((field(x/24+23,y/12+17)-.5)*15);
  }
  return {values,ochre};
}

function pebble(ctx,x,y,rx,ry,v) {
  const ang=(v-.5)*.6;
  ctx.save();ctx.translate(x,y);ctx.rotate(ang);
  const shade=v>.63?'#928064':v<.24?'#777568':'#ac9070';
  path(ctx,[[-rx,ry*.18],[-rx*.69,-ry*.59],[-rx*.03,-ry],[rx*.72,-ry*.46],[rx,ry*.22],[rx*.38,ry*.79],[-rx*.45,ry*.92]],shade,'rgba(54,43,34,.52)',.65);
  path(ctx,[[-rx*.65,-ry*.45],[-rx*.06,-ry*.83],[rx*.5,-ry*.46]],'', 'rgba(239,213,166,.60)',.75);
  path(ctx,[[-rx*.67,ry*.58],[rx*.35,ry*.69],[rx*.72,ry*.31]],'','rgba(66,53,46,.32)',.65);
  ctx.restore();
}

function outsideAir(world) {
  const seen=new Uint8Array(W*H), queue=new Int32Array(W*H);
  let head=0,tail=0;
  function enter(i) {
    if(i>=0 && i<seen.length && !seen[i] && world.cells[i]==null) {
      seen[i]=1;queue[tail++]=i;
    }
  }
  for(let x=0;x<W;x++)enter(x);
  for(let y=0;y<H;y++){enter(y*W);enter(y*W+W-1);}
  while(head<tail) {
    const i=queue[head++];
    if(i%W>0)enter(i-1);
    if(i%W<W-1)enter(i+1);
    enter(i-W);enter(i+W);
  }
  return seen;
}

function plank(ctx,x,y,w,h,vertical) {
  const g=ctx.createLinearGradient(x,y,x+(vertical?w:0),y+(vertical?0:h));
  g.addColorStop(0,'#c29a63');g.addColorStop(.16,'#b58b59');g.addColorStop(1,'#99704a');
  ctx.fillStyle=g;ctx.fillRect(x,y,w,h);
  ctx.save();ctx.beginPath();ctx.rect(x+.5,y+.45,Math.max(.1,w-1),Math.max(.1,h-.9));ctx.clip();
  ctx.translate(x,y);
  if(vertical){ctx.transform(0,1,1,0,0,0);[w,h]=[h,w];}
  for(let i=0;i<3;i++) {
    const yy=h*(.22+i*.25);
    ctx.beginPath();ctx.moveTo(0,yy);ctx.bezierCurveTo(w*.27,yy-.65,w*.62,yy+.72,w,yy-.35);
    ctx.lineWidth=.44;ctx.strokeStyle=i===0?'#e2bb83':'#815d3f';ctx.stroke();
  }
  ctx.restore();ctx.strokeStyle='#62482f';ctx.lineWidth=.9;ctx.strokeRect(x+.3,y+.3,vertical?h-.6:w-.6,vertical?w-.6:h-.6);
}

// A floor that still spans several columns can bow without turning into a
// staircase. The centre of its visible strip passes through every live board.
function bentPlank(ctx,from,to,rows) {
  const left=from*G,width=(to-from)*G;
  if(rows.slice(from,to).every(row=>row===rows[from])) {
    plank(ctx,left,rows[from]*G,width,G,false);return;
  }
  const samples=[];
  for(let x=left;x<=to*G+.1;x+=G/4) {
    const at=clamp(x/G-.5,from,to-1),i=Math.floor(at),fraction=at-i;
    const f=fraction*fraction*(3-2*fraction);
    samples.push([x,G*(rows[i]*(1-f)+rows[Math.min(to-1,i+1)]*f)]);
  }
  const shape=[...samples,...samples.slice().reverse().map(([x,y])=>[x,y+G])];
  path(ctx,shape,'#ac8050','#62482f',.85);
  for(const [fraction,color] of [[.2,'#dbb17d'],[.57,'#90673f'],[.77,'#b78d58']]) {
    path(ctx,samples.map(([x,y])=>[x,y+G*fraction+.15*Math.sin(x/4)]),'',color,.54);
  }
}

function paintBurial(ctx, box, burial, ghost = false) {
  const softRatio = burial ? clamp(burial.soft / 300, 0, 1) : 1;
  const boneRatio = burial ? clamp(burial.bone / 850, 0, 1) : 1;
  const placement = new DOMMatrix([(box.w - 4)*G/100, 0, 0, G/10, 2*G, (box.h - 1.48)*G]);
  const shape = data => {
    const outline = new Path2D();
    outline.addPath(new Path2D(data), placement);
    return outline;
  };
  ctx.save();
  if (ghost || softRatio > .04) {
    ctx.fillStyle = ghost ? 'rgba(245, 237, 206, 0.30)' : 'rgba(196, 178, 146, '+(.36*softRatio)+')';
    ctx.fill(shape('M1 -2.6 C-1 -4.6 .3 -8.2 4.3 -9.3 C8 -10.4 12.9 -9.3 14 -6.3 '+
      'C16 -5.5 18 -5.7 20 -6.9 C25 -8.8 32 -8.5 38 -6.3 C44 -4.6 49 -4.9 55 -4.9 '+
      'C66 -4.3 72 -3.4 81 -2.5 L90 -1.5 C93 -.9 94 -1.9 95 -3.3 C96 -4.2 97.7 -3.7 98.5 -2.4 '+
      'L100 .6 Q99.7 2.8 95 2.9 L66 2.8 C59 2.7 55 3.6 50 3.1 C38 2 29 2.4 20 2.2 '+
      'C16.9 2.1 14 1.1 11.8 1.3 C7.4 2.7 2.5 1.2 1 -2.6 Z'));
  }
  if (!ghost && boneRatio > .05) {
    ctx.strokeStyle = 'rgba(232, 217, 186, '+(.78*Math.max(.18,boneRatio))+')';
    ctx.lineWidth = .95; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.stroke(shape('M10 -.7 C4.8 .6 1.4 -1.8 2.4 -5.4 C3.1 -8.5 8.5 -9.5 11.5 -7.1 '+
      'Q13.9 -5.1 12 -3.2 L13.7 -2.1 L11.1 -.8 M13.8 -1.9 Q23 -4.8 34 -3.7 '+
      'T49 -2.1 M48 -3.4 Q54 -4.5 58 -1.4 Q54.8 1.5 49 -.1'));
    if (boneRatio < .65) ctx.setLineDash([1.4+boneRatio*2.2, .8+(.65-boneRatio)*1.5]);
    ctx.stroke(shape('M23 -4 Q26 -5.2 28 -.2 M27 -4.2 Q30 -5.6 32 -.3 '+
      'M31 -4.1 Q34 -5.1 36 -.9 M35 -3.7 Q38 -4.5 39.5 -1.4 '+
      'M56 -1.5 L71 -.9 L89 .1 M55 -.1 L71 .8 L90 1.5 M89 .1 L95 -1'));
  }
  ctx.restore();
}

function paintCoffin(ctx,world) {
  const b=world.coffin;
  if(!b)return;
  const local=(i,j)=>((b.y+(b.offsets?.[i]??0)+j)*W+b.x+i);
  const grain=(i,j)=>world.cells[local(i,j)]?.material===4;
  const floors=Array.from({length:b.w},(_,i)=>b.h-1+(b.floorDrop?.[i]??0));
  const height=1+Math.max(...floors);
  const slumped=floors.map((j,i)=>b.collapsed && i>0 && i<b.w-1 && grain(i,j-1)?j-1:-1);
  const enclosed=outsideAir(world);
  // Occupancy is classified in the physical grid. Connected runs are then
  // projected on the fitted timber axis, preserving a straight plank.
  const offset=b.offsets?.[0]??0, end=b.offsets?.[b.w-1]??0;
  const slope=(end-offset)/Math.max(1,b.w-1);
  ctx.save();ctx.translate(b.x*G,(b.y+offset-.5*slope)*G);ctx.transform(1,slope,0,1,0,0);
  function runs(j,test,visit) {
    let from=-1;
    for(let i=0;i<=b.w;i++) {
      const hit=i<b.w && test(i,j);
      if(hit && from<0)from=i;
      if(!hit && from>=0){visit(from,i);from=-1;}
    }
  }
  const cavity=ctx.createLinearGradient(0,G,0,(height-1)*G);
  cavity.addColorStop(0,'#4b4435');cavity.addColorStop(.29,'#655641');cavity.addColorStop(.77,'#78654d');cavity.addColorStop(1,'#63513e');
  ctx.fillStyle=cavity;ctx.beginPath();
  for(let j=1;j<height-1;j++) {
    runs(j,(i,k)=>{
      if(i===0 || i===b.w-1)return false;
      const idx=local(i,k);
      if(world.cells[idx] || enclosed[idx])return false;
      let roof=false,floor=false;
      for(let n=k-1;n>=0;n--) if(grain(i,n)){roof=true;break;}
      for(let n=k+1;n<=floors[i];n++) if(grain(i,n)){floor=true;break;}
      return roof&&floor;
    },(from,to)=>ctx.rect(from*G,j*G,(to-from)*G,G+.02));
  }
  ctx.fill();
  ctx.save();ctx.clip();
  for(let j=1;j<height;j++) {
    const yy=(j+.32)*G;
    ctx.beginPath();ctx.moveTo(0,yy);ctx.bezierCurveTo(b.w*G*.24,yy-.7,b.w*G*.6,yy+.9,b.w*G,yy-.2);
    ctx.strokeStyle='rgba(174,145,106,.19)';ctx.lineWidth=.57;ctx.stroke();
  }
  const shade=ctx.createLinearGradient(G,0,(b.w-1)*G,0);
  shade.addColorStop(0,'rgba(47,40,29,.35)');shade.addColorStop(.32,'rgba(86,69,47,0)');
  shade.addColorStop(.75,'rgba(142,123,94,.12)');shade.addColorStop(1,'rgba(41,37,27,.36)');
  ctx.fillStyle=shade;ctx.fillRect(0,0,b.w*G,height*G);
  ctx.restore();
  ctx.save();ctx.beginPath();
  for(let j=1;j<height-1;j++) {
    runs(j,(i,k)=>i>0&&i<b.w-1&&k<floors[i]&&!world.cells[local(i,k)],
      (from,to)=>ctx.rect(from*G,j*G,(to-from)*G,G));
  }
  ctx.clip();
  paintBurial(ctx,b,world.phosphorus?.burial);
  ctx.restore();
  // Short side boards run across the grain of the lid and floor. Each newly
  // broken lid segment is drawn only at its measured current row.
  for(const i of [0,b.w-1]) {
    let from=-1;
    for(let j=1;j<=floors[i];j++) {
      const hit=j<floors[i] && grain(i,j);
      if(hit && from<0)from=j;
      if(!hit && from>=0){plank(ctx,i*G,from*G,G,(j-from)*G,true);from=-1;}
    }
  }
  for(let j=0;j<height;j++) {
    runs(j,(i,k)=>grain(i,k) && k!==floors[i] && k!==slumped[i] &&
      (k===0 || (i>0 && i<b.w-1)),(from,to)=>plank(ctx,from*G,j*G,(to-from)*G,G,false));
  }
  for(const rows of [floors,slumped]) {
    runs(0,i=>rows[i]>=0 && grain(i,rows[i]),(from,to)=>bentPlank(ctx,from,to,rows));
  }
  if(b.weathered) {
    for(let i=0;i<b.w;i++)for(let j=0;j<=floors[i];j++) {
      const cell=world.cells[local(i,j)];
      if(cell?.material!==4 || !cell.weathered)continue;
      const x=i*G,y=j*G;
      ctx.fillStyle=cell.weathered>1?'rgba(70,73,57,.53)':'rgba(100,101,78,.36)';
      ctx.fillRect(x,y,G,G);
      for(let k=0;k<2+cell.weathered;k++) {
        const fx=x+hash(i,k,j)*G, fy=y+hash(k,i,j+2)*G;
        path(ctx,[[fx,fy],[Math.min(x+G,fx+1.5+k*.47),fy+.21]],'','rgba(62,55,43,.65)',.55);
      }
    }
  }
  ctx.restore();
  // Fractured material can also travel outside the original coffin bounds.
  for(let idx=0;idx<world.cells.length;idx++) {
    const cell=world.cells[idx];
    if(cell?.material!==4)continue;
    const gx=idx%W,gy=Math.floor(idx/W),i=gx-b.x;
    const j=gy-b.y-(b.offsets?.[i]??0);
    if(i>=0 && i<b.w && j>=0 && j<=floors[i])continue;
    const x=gx*G,y=gy*G,v=hash(gx,gy,world.seed);
    path(ctx,[[x+.2,y+G*.38],[x+G*.59,y+.6],[x+G-.2,y+G*.24],
      [x+G*.88,y+G-.35],[x+.55,y+G-.4]],cell.weathered?'#766c53':'#a18356','#574c38',.65);
    path(ctx,[[x+.8,y+G*.64],[x+G*.58,y+G*(.42+v*.1)],[x+G-.7,y+G*.5]],'','#b5a07a',.62);
  }
}

function makeGround(world, tex, seed) {
  const c=makeLayer(), ctx=c.getContext('2d');
  const tops=surfaceLine(world);
  const image=ctx.createImageData(WIDTH,HEIGHT), data=image.data;
  const colors=soils[world.siteId]||soils.terrace;
  const open=outsideAir(world);
  // Smooth the visual boundaries between adjacent, intact original columns.
  const layers = Array.from({length:W},(_,x)=>{
    const levels=[tops[x],H,H,H];
    for(let y=tops[x];y<H;y++) {
      const cell=world.cells[y*W+x];
      if(cell && cell.material>0 && cell.material<4 && y<levels[cell.material]) levels[cell.material]=y;
    }
    return levels;
  });
  const initial=world.initialSurface||tops;
  const lamina=new Uint8Array(W*H);
  world.cells.forEach((cell,i)=>{
    if(cell?.fabric==='settled' && isLaminaCell(world,i%W,Math.floor(i/W))) lamina[i]=1;
  });
  const smoothed = layers.map((levels,x)=>levels.map((level,k)=>{
    let sum=level*4, weight=4;
    for(let dx=-3;dx<=3;dx++) {
      const neighbor=x+dx;
      if(!dx || neighbor<0 || neighbor>=W) continue;
      const value=layers[neighbor][k];
      if(Math.abs(value-level)>2) continue;
      const w=4-Math.abs(dx);
      sum+=value*w; weight+=w;
    }
    return sum/weight;
  }));
  const cellAt=(x,y)=>world.cells[Math.floor(y/G)*W+Math.floor(x/G)];
  for(let px=0;px<WIDTH;px++) {
    const x=Math.min(W-1,Math.floor(px/G)), near=clamp(x+(px/G-x<.5?-1:1),0,W-1);
    const t=Math.abs(px/G-x-.5);
    const top=tops[x], naturalTop=world.cells[top*W+x]?.deposit==='natural';
    const closeSurface=naturalTop && world.cells[tops[near]*W+near]?.deposit==='natural' && Math.abs(tops[near]-top)<2;
    const gentleSlope=Math.abs(tops[near]-top)<=4 && world.cells[top*W+x]?.material!==4;
    const rounding=clamp((t-.16)/.34)**1.5*.39;
    const movingTop=gentleSlope?top*(1-t)+tops[near]*t:
      world.cells[top*W+x]?.material!==4?top+(tops[near]-top)*rounding:top;
    const lip=world.cells[top*W+x]?.material===4?0:(noise(px/5,seed)-.5)*1.3;
    const start=Math.max(0,Math.round((closeSurface?smoothed[x][0]*(1-t)+smoothed[near][0]*t:movingTop)*G+lip));
    const boundary=[0,1,2,3].map(i=>(smoothed[x][i]*(1-t)+smoothed[near][i]*t)*G+
      1.4*Math.sin(px/27+i*4+seed%7)+.6*Math.sin(px/5.8+i));
    for(let py=start;py<HEIGHT;py++) {
      const y=Math.min(H-1,Math.max(top, Math.floor(py/G))), cell=world.cells[y*W+x];
      if(!cell || cell.material===4) continue;
      let m=cell.material;
      if(m<4 && cell.deposit==='natural') {
        for(let k=1;k<=3;k++) {
          if(Math.abs(layers[x][k]-layers[near][k])<=2 && Math.abs(y-layers[x][k])<2 && (m===k || m===k-1))
            m=py<boundary[k]? k-1:k;
        }
      }
      let tone=colors[m];
      const i=py*WIDTH+px, di=i*4;
      let grain=tex.values[i], rust=tex.ochre[i];
      if(cell.deposit && cell.deposit!=='natural' && m<4) {
        // Parcel edges break into small aggregates when differently coloured
        // material is mixed. Keep the interior of each grid cell legible.
        const fx=px/G-x-.5, fy=py/G-y-.5;
        const wobble=tex.values[i]*.013+tex.ochre[i]*.018;
        const ax=Math.abs(fx+wobble*.6), ay=Math.abs(fy-wobble*.45);
        const ox=ax>ay?Math.sign(fx):0,oy=ox?0:Math.sign(fy);
        const bx=x+ox, by=y+oy, edge=Math.max(ax,ay);
        if(edge>.19 && bx>=0 && bx<W && by>=0 && by<H) {
          const other=world.cells[by*W+bx];
          if(other && other.material<4 && other.material!==m) {
            const soft=clamp((edge-.19)*1.7,0,.8);
            const fleck=hash(px>>1,py>>1,seed+791);
            const blend=soft*(.58+fleck*.19);
            const adj=colors[other.material];
            tone=[tone[0]+(adj[0]-tone[0])*blend,tone[1]+(adj[1]-tone[1])*blend,
              tone[2]+(adj[2]-tone[2])*blend];
          }
        }
        const shift=(cell.origin??0)%251;
        const idx=Math.min(tex.values.length-1, (py*WIDTH+((px+shift)%WIDTH)));
        grain=tex.values[idx]-3;
        if(lamina[y*W+x]) {
          tone=mixColor(tone,[165,143,109],.09);
          grain=grain*.68+Math.sin(py*1.15+Math.sin(px/24))*3.0;
        } else if(cell.deposit==='overbank') {
          tone=mixColor(tone,grainClass(world,cell)===2?[172,139,100]:[156,137,104],.38);
        }
      }
      if(cell.dungResidue)grain-=Math.min(22,cell.dungResidue*(18+6*noise(px/6,seed)));
      // Oblique fine lenses vary in length with the surrounding discontinuous strata.
      if(m<4 && cell.deposit==='natural') {
        const rel=py-boundary[m];
        const fine=Math.cos(rel*.37+1.3*Math.sin(px/68+m)+.67*Math.sin(px/32+m));
        const intensity=(tex.ochre[Math.min(tex.ochre.length-1,i+67)]+8)*.29;
        grain+=Math.max(0,fine-.60)*intensity*(m===3?-3.5:2.1);
      }
      const nearTop = py-start;
      if(nearTop<2) grain-=10;
      data[di]=tone[0]+grain+rust*.44; data[di+1]=tone[1]+grain*.92+rust*.1;
      data[di+2]=tone[2]+grain*.80-rust*.23; data[di+3]=255;
    }
  }
  // Reconstruct the material in the adjoining unexcavated section from the
  // original ID carried by every soil parcel, including parcels now in spoil.
  const original=new Uint8Array(W*H), dust=[211,193,161];
  for(const cell of world.cells) if(cell && cell.material<4 && cell.origin>=0) original[cell.origin]=cell.material;
  const cut=new Uint8Array(W), left=new Int16Array(W), right=new Int16Array(W);
  for(let x=0;x<W;x++) {
    for(let y=initial[x];y<H;y++) if(!world.cells[y*W+x]) {cut[x]=1;break;}
  }
  for(let x=0;x<W;x++) left[x]=cut[x] && x>0 && cut[x-1]?left[x-1]:x;
  for(let x=W-1;x>=0;x--) right[x]=cut[x] && x+1<W && cut[x+1]?right[x+1]:x;
  // Looking across open air, we see the lit far bank at a slight recession.
  // A concave bend in its layers, side lighting and a near-edge shadow
  // separate it from the foreground section. Only enclosed wood is dark.
  for(let x=0;x<W;x++) {
    const startX=Math.ceil(x*G), endX=Math.ceil((x+1)*G);
    const top=initial[x]*G;
    const span=(right[x]-left[x]+1)*G;
    for(let px=startX;px<endX;px++) {
      const u=clamp((px-left[x]*G)/Math.max(1,span));
      const bend=Math.sin(Math.PI*u);
      const rimLight=clamp(1-u*2.3);
      const bank=Math.min(21,span*.13)*bend;
      const floorPx=tops[x]*G;
      const lip=top+Math.min(5,(floorPx-top)*.14)*bend;
      for(let py=Math.max(0,Math.ceil(lip));py<HEIGHT;py++) {
        const i=py*WIDTH+px, di=i*4;
        if(data[di+3]) continue;
        {
          const depth=clamp((py-top)/Math.max(14,floorPx-top));
          const rise=bank*(1-.35*depth)+1.1*Math.sin(px/8+seed%5);
          const fy=clamp((py+rise)/G,0,H-1), row=Math.floor(fy);
          const m=original[row*W+x], m2=original[Math.min(H-1,row+1)*W+x];
          const blend=m===m2?0:clamp((fy-row-.6)*2.5);
          const a=colors[m], b=colors[m2];
          const overhead=py>floorPx && !world.cells[Math.floor(py/G)*W+x];
          const light=overhead?(open[Math.floor(py/G)*W+x]?.72:.53):
            .87+.12*rimLight-.15*depth-.11*u*u;
          const soften=overhead?.12:.32+.09*bend;
          const nearEdge=clamp(1-Math.abs(floorPx-py)/3.2);
          const sideHatch=Math.max(0,Math.sin((px+(py-top)*(.12+.35*u))*.62+tex.ochre[i]*.2)-.72)*12;
          const lipTone=clamp(1-(py-lip)/4)*13;
          const facet=noise(px/22+(py-top)*.008,seed+94)*13-6;
          const grit=tex.values[i]*.60+tex.ochre[i]*.22-sideHatch-nearEdge*13+lipTone+facet;
          for(let ch=0;ch<3;ch++) {
            const grain=(a[ch]+(b[ch]-a[ch])*blend)*light;
            data[di+ch]=grain*(1-soften)+dust[ch]*soften+grit;
          }
        }
        data[di+3]=255;
      }
    }
  }
  ctx.putImageData(image,0,0);
  const r=random(seed+8146);
  // Detrital grains and tiny discontinuous bedding marks with different density per layer.
  for(let i=0;i<9200;i++) {
    const x=r()*WIDTH,y=r()*HEIGHT, v=r(), f=r();
    const cell=cellAt(x,y);
    if(!cell || cell.material===4 || y<tops[Math.floor(x/G)]*G+2) continue;
    const m=cell.material;
    if(m===0 && v<.11) {
      path(ctx,[[x,y],[x+1.6+f*2.8,y+(r()-.4)*1.6]],'',f>.34?'rgba(197,161,111,.44)':'rgba(38,39,29,.46)',.8);
    } else if(v<.45) {
      const s=(m===2?1.6:1.0)*(.3+f*1.1);
      ellipse(ctx,x,y,s,.25+f*.38, f>.42?'rgba(247,215,164,.37)':'rgba(47,40,35,.39)',(r()-.5)*.7);
    } else if(v<.53) {
      const len=(1.5+r()*6)*(m===3?1.5:1), tilt=(r()-.47)*.2;
      path(ctx,[[x,y],[x+len*.42,y+tilt*len*.3-.4],[x+len,y+tilt*len]],'','rgba(72,53,38,.29)',.55);
    } else if(v>.985 && m>0) {
      const extraGravel=world.siteId==='shimian' && m===3;
      const scale=(extraGravel?2.2:m===3?1.7:1)*(.6+r()*1.2);
      pebble(ctx,x,y,2.2*scale,1.13*scale,r());
    }
  }
  // Render only channels present in the model. A root or burrow cannot cross
  // intact cells simply because its illustration would look attractive there.
  for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
    const cell=world.cells[x+y*W];
    if(!cell || cell.material===4) continue;
    if(cell.burrow) {
      const flag='burrow';
      const v=hash(x,y,seed), cx=(x+.47+v*.16)*G, cy=(y+.46)*G;
      const palette='#5c4d3b';
      ellipse(ctx,cx,cy,2.6,1.95,palette,(v-.5)*1.4);
      for(const [dx,dy] of [[-1,1],[0,1],[1,1],[1,0]]) {
        if(x+dx<0 || x+dx>=W) continue;
        const next=world.cells[(y+dy)*W+x+dx];
        if(!next?.[flag]) continue;
        const nx=(x+dx+.47+hash(x+dx,y+dy,seed)*.16)*G, ny=(y+dy+.46)*G;
        path(ctx,[[cx,cy],[(cx+nx)*.5+.5,(cy+ny)*.5],[nx,ny]],'',palette,3.4);
      }
    }
    if((cell.organic>0 || cell.dungResidue>.045) && hash(x,y,46)>.24) {
      const v=hash(x,y,29);
      ellipse(ctx,(x+.2+v*.6)*G,(y+.61)*G,1.1+v,1,'#554334',v);
    }

  }
  paintCoffin(ctx,world);
  // Vegetation belongs to surviving, original ground. Bare spoil stays bare.
  const grasses=random(seed^98345);
  for(let i=0;i<1750;i++) {
    const x=grasses()*WIDTH, col=Math.min(W-1,Math.floor(x/G));
    const top=tops[col], cell=world.cells[top*W+col], density=noise(x/26,seed+73);
    const len=(2+grasses()*8)*(density+.22);
    if(!cell || cell.material!==0 || cell.deposit!=='natural' || initial[col]!==top) continue;
    const right=Math.min(W-1,col+1), base=top*G+.6;
    const y=base+(Math.abs(tops[right]-top)<2 ? (tops[right]-top)*(x/G-col)*G*.6:0);
    const lean=(grasses()-.41)*len*.68;
    path(ctx,[[x-.65,y+.15],[x+lean,y-len],[x+.6,y+.5]],['#505c3a','#737a44','#879057','#646b41'][Math.floor(grasses()*4)]);
  }
  for(const [position, size] of [[.084,11],[.118,7],[.771,9],[.904,16]]) {
    const x=(position+(hash(Math.round(position*1000),18,seed)-.5)*.037)*WIDTH;
    const idx=clamp(Math.floor(x/G),0,W-1), top=tops[idx];
    if(top!==initial[idx] || world.cells[top*W+idx]?.deposit!=='natural') continue;
    tree(ctx,x,top*G+.6,size,seed+idx*3);
  }
  return {canvas:c,tops,hasCoffin:!!world.coffin};
}

function displayAspect(ctx) {
  const transform=ctx.getTransform();
  return Math.sqrt(Math.abs(transform.d/transform.a)) || 1;
}

function cow(ctx,x,y,step,facing,scale,slope,posture,walk) {
  const ink='#413b2d', hair='#a3784b', light='#c8a16d';
  const aspect=displayAspect(ctx);
  ctx.save();ctx.translate(x,y);ctx.rotate(slope);ctx.scale(facing*scale*aspect,scale/aspect);
  for(const [base,lag] of [[-11,0],[-8,1],[8,1],[11,0]]) {
    const stride=Math.sin(step+lag*Math.PI)*3.4*walk;
    const footY=-Math.max(0,Math.cos(step+lag*Math.PI))*1.2*walk;
    path(ctx,[[base,-10],[base+2,-9],[base+2+stride*.5,-4],[base+stride+1,footY],
      [base+stride-1.6,footY],[base-1+stride*.5,-4]],lag?ink:'#785c42');
    path(ctx,[[base+stride-1.4,footY],[base+stride+1.4,footY]],'','#392f25',1);
  }
  ctx.beginPath();ctx.moveTo(-15,-16);ctx.bezierCurveTo(-18,-13,-16,-7,-9,-7);
  ctx.bezierCurveTo(-2,-7,3,-6,9,-8);ctx.quadraticCurveTo(14,-9,14,-15);
  ctx.bezierCurveTo(12,-20,11,-20,5,-19.4);ctx.bezierCurveTo(-3,-19,-9,-20.5,-15,-16);
  ctx.closePath();ctx.fillStyle=hair;ctx.fill();ctx.strokeStyle=ink;ctx.lineWidth=.8;ctx.stroke();
  path(ctx,[[-13,-16],[-11,-18],[-5,-18.2],[-6.8,-16],[-7,-13.7],[-10,-14.1]],'#cab18a');
  path(ctx,[[-1,-7.6],[1,-10],[3.6,-11],[4.5,-8]],'#d8bd92');
  ctx.save();ctx.translate(11,-16);ctx.rotate(posture*.24);
  path(ctx,[[-2,-2],[2,-4.3],[7,-3],[10.3,-1],[11,3],[9,4],[5,2],[1,1]],hair,ink,.8);
  path(ctx,[[4,-3],[1,-7],[4,-6],[5,-4]],light,ink,.55);
  path(ctx,[[7,-3],[8,-6],[9,-7],[9,-4]],'#e8d9af',ink,.5);
  ellipse(ctx,7.6,-1.2,.75,.70,'#2e3025');
  ellipse(ctx,10,2.7,1.5,.9,'#775746',.2);ctx.restore();
  // The tail lifts during a stop and trails the rump during walking.
  const tipX=-19.5-posture*4, tipY=-6.5-posture*10.5;
  ctx.beginPath();ctx.moveTo(-14,-16);ctx.quadraticCurveTo(-18.2,-17-posture*3,-18.6,-11-posture*6);
  ctx.quadraticCurveTo(-19,-5.5-posture*11,tipX,tipY);
  ctx.strokeStyle=ink;ctx.lineWidth=.95;ctx.stroke();
  ellipse(ctx,tipX,tipY,1.05,1.55,'#554333',.5);ctx.restore();
}

function grazingScene(ctx,frame,ground,progress) {
  const x0=clamp(Math.floor(frame.focus?.x??80),0,W-1);
  const heights=ground.tops;
  function at(x) {
    const p=clamp(x/G-.5,0,W-1),a=Math.floor(p),f=p-a;
    return G*(heights[a]*(1-f)+heights[Math.min(W-1,a+1)]*f);
  }
  const route=frame.pasture || {left:0,right:W-1,entry:x0<W/2?0:W-1};
  const direction=route.entry===0?1:route.entry===W-1?-1:(route.direction||1);
  const focusX=(x0+.5)*G, aspect=displayAspect(ctx);
  const pastureLeft=route.left*G,pastureRight=(route.right+1)*G;
  // Reserve room for the whole animal, including the lowered head and tail.
  // On a phone the visual width is capped against the same physical corridor.
  const scale=Math.min(1.40,1.62/aspect),halfBody=23*scale*aspect;
  const limitA=pastureLeft+halfBody,limitB=pastureRight-halfBody;
  if(limitB<=limitA)return;
  function footing(center) {
    const legX=9.7*scale*aspect;
    const rear=at(center-legX),front=at(center+legX);
    const grade=(front-rear)/(2*legX);
    const baseline=(rear+front)*.5;
    let clearance=0;
    for(let dx=-halfBody;dx<=halfBody;dx+=G*.55) {
      const terrain=at(center+dx);
      const footLine=baseline+dx*grade;
      const belly=Math.abs(dx)<legX?2:4;
      clearance=Math.max(clearance,footLine-terrain-belly);
    }
    return {y:baseline-Math.max(0,clearance)-1,angle:Math.atan(grade),
      safe:Math.abs(grade)<=.41 && clearance<G*.84};
  }
  const ideal=focusX+direction*15*scale*aspect;
  let stop=null;
  for(const offset of [0,-.5,.5,-1,1,-1.5,1.5,-2,2]) {
    const px=clamp(ideal+offset*G,limitA,limitB);
    if(Math.abs(px-ideal)<=2.5*G && footing(px).safe){stop=px;break;}
  }
  if(stop===null)return;
  const walkIn=clamp(progress/.33),walkOut=clamp((progress-.65)/.33);
  const ease=u=>u*u*(3-2*u);
  // The full transect stays in view. Enter from the connected edge and
  // retrace that pasture when a pit cuts off the opposite edge.
  const approach=direction===1?-halfBody-.5:WIDTH+halfBody+.5;
  const crosses=route.left===0 && route.right===W-1;
  const departure=crosses?(direction===1?WIDTH+halfBody+.5:-halfBody-.5):approach;
  const x=progress<=.65?approach+(stop-approach)*ease(walkIn):stop+(departure-stop)*ease(walkOut);
  const pose=footing(x);
  const face=progress>.65 && Math.sign(departure-stop)!==direction?-direction:direction;
  const walking=progress<.32 || progress>.65 ? 1:0;
  const distance=Math.abs(x-(progress<=.65?approach:stop));
  const posture=clamp((progress-.32)/.10)*clamp((.65-progress)/.09);
  if(progress<.99) {
    ctx.save();
    ellipse(ctx,x,pose.y,13*scale*aspect,.9,'rgba(63,51,32,.16)',pose.angle);
    cow(ctx,x,pose.y,walking?distance*.18:0,face,scale,pose.angle,posture,walking);ctx.restore();
  }
  const center=footing(stop);
  for(const [j,deposit] of (frame.deposits||[]).entries()) {
    const q=(progress-(.415+j*.048))/.11;
    if(q<=0 || q>=1)continue;
    const destination=(deposit.x+.5)*G;
    const fromX=stop-direction*14.8*scale*aspect;
    const startY=center.y-12.2*scale/aspect, floorY=at(destination)-1.4;
    const px=fromX+(destination-fromX)*q,py=startY+(floorY-startY)*q*q;
    ellipse(ctx,px,py,1.15+deposit.amount*.52,1.4,'#534430',j*.22);
  }
}

function drawDung(ctx,world,ground,frame,progress,previousWorld) {
  for(let col=0;col<W;col++) {
    const y=ground.tops[col], cell=world.cells[y*W+col];
    if(!cell?.freshDung)continue;
    let amount=cell.freshDung;
    if(frame?.type==='grazing') {
      const count=frame.deposits?.findIndex(d=>d.x===col) ?? -1;
      if(count>=0) {
        const old=previousWorld?.cells[y*W+col]?.freshDung || 0;
        amount=old+(amount-old)*rainTween(progress,.50+count*.048,.56+count*.048);
      }
    }
    if(amount<.035)continue;
    const x=(col+.5)*G, size=Math.sqrt(Math.min(3,amount));
    ellipse(ctx,x,y*G-.66,2.6*size,.77*size,'#302b20aa');
    ellipse(ctx,x-.3,y*G-size,1.85*size,.88*size,'#4d3e29',-.12);
    ellipse(ctx,x-.72,y*G-size*1.55,1.02*size,.31*size,'#a58a5c99',-.12);
  }
}

function mixColor(a,b,t) {
  return a.map((v,i)=>Math.round(v*(1-t)+b[i]*t));
}

function localActivity(ctx,frame,progress,ground,seed) {
  if(frame.type==='grazing') {
    ctx.save();ctx.beginPath();ctx.moveTo(0,-500);ctx.lineTo(WIDTH,-500);
    for(let i=W-1;i>=0;i--)ctx.lineTo((i+.5)*G,ground.tops[i]*G);
    ctx.lineTo(0,ground.tops[0]*G);ctx.closePath();ctx.clip();
    grazingScene(ctx,frame,ground,progress);
    ctx.restore();
  }
  if(!['slump','collapse','weathering'].includes(frame.type) || !frame.focus)return;
  const {x,y}=frame.focus;
  for(let i=0;i<15;i++) {
    const q=(progress-.18)*1.5-hash(i,67,seed)*.39;
    if(q<=0 || q>=1)continue;
    const sx=(x+.5)*G+(hash(i,71,seed)-.5)*17;
    const sy=(y+.25)*G-2+q*q*(4+hash(i,62,seed)*10);
    ellipse(ctx,sx,sy,1.2-q*.6,.51,'rgba(177,142,97,'+(.54*Math.sin(Math.PI*q))+')',q+i*.34);
  }
}

// Round corners within the traversed cell. The centreline re-enters the next
// cell on its shared face, including right-angle passages beside the timber.
function grainOnPath(route,t) {
  const k=clamp(t,0,1)*(route.length-1), j=Math.min(route.length-2,Math.floor(k)), f=k-j;
  const a=route[j], b=route[j+1];
  let x=a.x+(b.x-a.x)*f, y=a.y+(b.y-a.y)*f;
  const span=.31;
  const corner=f<span && j>0?j:f>1-span && j+2<route.length?j+1:null;
  if(corner!==null) {
    const p=route[corner-1], q=route[corner], r=route[corner+1];
    const u=(k-corner+span)/(2*span), c=1-u;
    x=c*c*(q.x+(p.x-q.x)*span)+2*c*u*q.x+u*u*(q.x+(r.x-q.x)*span);
    y=c*c*(q.y+(p.y-q.y)*span)+2*c*u*q.y+u*u*(q.y+(r.y-q.y)*span);
  }
  return [(x+.5)*G,(y+.5)*G];
}

function underfloorTrails(ctx,moves,progress,colors,rain) {
  if(!moves.length || progress<=.018)return;
  ctx.save();
  for(let i=0;i<moves.length;i++) {
    const p=moves[i],r=hash(p.origin??i,3,57);
    const onset=.04+.26*r, duration=.47+.16*(1-r);
    for(let j=0;j<7;j++) {
      const t=(progress-onset-j*.023)/duration;
      if(t<0 || t>1.16)continue;
      const u=clamp(t), point=grainOnPath(p.path,u);
      const envelope=Math.min(1,t*11,Math.max(0,(1.16-t)*6.25));
      const spread=.9*Math.sin(Math.PI*u);
      const dx=(hash(j,6,i)-.5)*(1+spread),dy=(hash(j,13,i)-.5)*(1+spread);
      const size=(.65+hash(j,9,i)*.79)*(j===0?1.5:1);
      ctx.globalAlpha=envelope*(j===0?.98:.72);
      const x=point[0]+dx,y=point[1]+dy;
      ellipse(ctx,x,y,size,size*.64,colors[p.material]||'#bd9968',r+j*.3);
      ellipse(ctx,x-size*.25,y-size*.36,size*.49,size*.23,rain?'#d8d2a8':'#d8b27e',r);
    }
  }
  ctx.restore();
}

// A repeated mineral ID can be picked up more than once. Schedule its next
// departure after the previous landing; all other parcels may move together.
const windFlights=new WeakMap();
function windTracks(frame,ground) {
  if(windFlights.has(frame))return windFlights.get(frame);
  const levels=Array.from(ground.tops), prior=new Map(), tracks=[];
  const moves=frame.transfers||[];
  for(let i=0;i<moves.length;i++) {
    const p=moves[i], backwards=frame.direction<0, direction=backwards?-1:1;
    if((p.tx-p.x)*direction<=0 || p.material===4)continue;
    const r=hash(p.origin??i,p.x,73), distance=Math.abs(p.tx-p.x);
    const before=prior.get(p.origin), onset=Math.max(.07+.45*i/Math.max(1,moves.length-1),
      before?before.end+.013:0), duration=.22+r*.060;
    const section=[];
    for(let k=0;k<=distance;k++)
      section.push(k===0?p.y:k===distance?p.ty:levels[p.x+direction*k]);
    const flight={p,r,section,direction,distance,start:onset,end:onset+duration};
    if(before)before.next=flight;
    prior.set(p.origin,flight);tracks.push(flight);
    levels[p.x]=Math.max(levels[p.x],p.y+1);levels[p.tx]=p.ty;
  }
  const stop=Math.max(.90,...tracks.map(t=>t.end));
  const value={tracks,stop};windFlights.set(frame,value);return value;
}

function driftingSand(ctx,frame,progress,ground,previousGround,world) {
  const {tracks,stop}=windTracks(frame,previousGround||ground);
  if(!tracks.length)return;
  const time=progress*stop/.94;
  const palette=soils[world.siteId]||soils.terrace;
  ctx.save();
  for(const f of tracks) {
    const {p,r,section,distance,direction}=f, t=(time-f.start)/(f.end-f.start);
    if(t<0 || (f.next && time>f.next.start) || (!f.next && progress>=1))continue;
    const source=(p.x+.5)*G, dest=(p.tx+.5)*G;
    const colour=palette[p.material]||palette[1];
    // One parcel is shown as a sheet of grains. Lift starts at the real
    // exposed face and each small hop follows its changing downwind profile.
    const grains=20, layer=(k)=>section[Math.max(0,Math.min(distance,k))]*G;
    for(let j=0;j<grains;j++) {
      const k=hash(j,p.origin,51), m=hash(j,p.origin,93);
      const delay=.27*(j/grains), travel=.69+.04*m;
      const q=clamp((t-delay)/travel);
      if(t<delay)continue;
      const u=q*distance, a=Math.min(distance-1,Math.floor(u)), mix=u-a;
      const ceiling=layer(a)*(1-mix)+layer(a+1)*mix;
      const hopCount=1+Math.floor((distance-1)*.36),high=Math.min(20,5+distance*1.5);
      const arc=Math.abs(Math.sin(Math.PI*hopCount*q))*(1-q*.42);
      const stagger=(k-.5)*G*.78;
      const airborne=q>0 && q<1;
      const height=high*(.23+m*.86)*arc;
      const x=source+(dest-source)*q+stagger;
      const y=ceiling-height+.05+(k-.5)*(airborne?2.6:.7);
      const radius=.54+m*1.03;
      const settledFade=f.next?1:clamp((1-progress)/.13);
      ctx.globalAlpha=airborne?.64+.33*m:settledFade*.67;
      const variation=(m-.32)*44;
      const tone=colour.map((n,i)=>Math.round(n+variation+[22,15,6][i]));
      ellipse(ctx,x,y,radius*(airborne?1.24:1.02),radius*.73,'rgb('+tone.join(',')+')',
        direction*(q+m)*.63);
      if(airborne && j%4===0) {
        // Backlit fine grains make a brief translucent puff at take-off.
        const fade=Math.sin(Math.PI*q);
        ctx.globalAlpha=.11*fade;
        ellipse(ctx,x-direction*(1.2+k),y+.45,2+3*k,1+m*2,'#d9b77d',direction*-.28);
      }
    }
    if(t>.06 && t<.52) {
      const fade=Math.sin((t-.06)/.46*Math.PI);
      ctx.globalAlpha=.21*fade;
      for(let j=0;j<3;j++) {
        const x=source+direction*(t*.28+j*.05)*distance*G;
        const y=p.y*G-1.8-(j+t)*1.4;
        ellipse(ctx,x,y,2.7+2.6*j,1.4+.65*j,'#e1bd87',direction*-.28);
      }
    }
  }
  ctx.restore();
}

const rainPlans=new WeakMap();
function localRainPlan(frame) {
  if(!frame || frame.type!=='rain' || frame.climate)return null;
  if(rainPlans.has(frame))return rainPlans.get(frame);
  const surface=(frame.transfers||[]).filter(t=>t.route==='surface' && t.x!==t.tx && t.material<4);
  if(!surface.length){rainPlans.set(frame,null);return null;}
  const sources=new Map(),sinks=new Map(),last=new Map(),tracks=[];
  for(let i=0;i<surface.length;i++) {
    const t=surface[i],distance=Math.abs(t.tx-t.x);
    const start=Math.max(.18+.38*i/Math.max(1,surface.length-1),(last.get(t.origin)||0)+.015);
    const end=start+.12+.13*Math.min(1,distance/20);
    const track={t,start,end};
    last.set(t.origin,end);tracks.push(track);
    for(const [map,x] of [[sources,t.x],[sinks,t.tx]]) {
      if(!map.has(x))map.set(x,[]);
      map.get(x).push(track);
    }
  }
  const scale=.83/Math.max(.83,...tracks.map(t=>t.end));
  for(const t of tracks){t.start*=scale;t.end*=scale;}
  const plan={sources,sinks,tracks};rainPlans.set(frame,plan);return plan;
}
function rainTween(q,a,b) {
  const k=clamp((q-a)/(b-a));return k*k*(3-2*k);
}
function rainLevel(tops,x) {
  const u=clamp(x/G-.5,0,W-1),i=Math.floor(u);
  return G*(tops[i]+(tops[Math.min(W-1,i+1)]-tops[i])*(u-i));
}

function drawOverbank(ctx,frame,progress,ground,previousGround) {
  const {entry,edge,level}=frame.water, dir=frame.direction;
  const rise=rainTween(progress,.04,.38), drain=rainTween(progress,.68,.95);
  const stage=(level+(1-rise+drain)*5.8)*G;
  const reach=Math.abs(edge-entry)+1;
  const wetCount=Math.max(1,Math.ceil(reach*rainTween(progress,.04,.47)));
  const boundary=entry===0?0:WIDTH;
  const front=boundary+dir*wetCount*G;
  const surface=x=>rainLevel(previousGround?.tops||ground.tops,x)*(1-progress)+rainLevel(ground.tops,x)*progress;
  if(rise<=.01 || drain>=.997)return;
  ctx.save();
  ctx.beginPath();ctx.moveTo(boundary,stage);ctx.lineTo(front,stage);
  for(let n=wetCount;n>=0;n--) {
    const x=boundary+dir*n*G;
    ctx.lineTo(x,Math.max(stage,surface(x)));
  }
  ctx.closePath();ctx.clip();
  const wash=ctx.createLinearGradient(0,stage,0,stage+G*7);
  wash.addColorStop(0,'rgba(180,178,137,.64)');
  wash.addColorStop(.5,'rgba(147,124,83,.76)');
  wash.addColorStop(1,'rgba(99,82,53,.62)');
  ctx.fillStyle=wash;ctx.fillRect(Math.min(front,boundary),stage,Math.abs(front-boundary),HEIGHT);
  path(ctx,[[boundary,stage+.45],[front,stage+.45]],'','#ebdbb4c7',1.12);
  const distance=Math.abs(front-boundary);
  for(let i=0;i<Math.ceil(distance/12);i++) {
    const x=Math.min(front,boundary)+((i*17+progress*141*dir+distance)%distance+distance)%distance;
    const y=stage+2+hash(i,40,frame.source.y)*8;
    path(ctx,[[x,y],[x+dir*(4+hash(i,3,9)*11),y+.28]],'','rgba(238,226,196,.48)',.55);
  }
  const moves=frame.transfers,sample=Math.min(37,moves.length);
  for(let i=0;i<sample;i++) {
    const p=moves[Math.floor(i*moves.length/sample)];
    const t=(progress-(.17+i/sample*.36))/.24;
    if(t<0 || t>1)continue;
    const to=(p.tx+.5)*G;
    const x=boundary+(to-boundary)*t, y=stage+1.4+(Math.max(stage,p.ty*G+.4)-stage)*t*t;
    const size=.5+p.grain*.33;
    ellipse(ctx,x,y,size*1.75,size,'#d8ba85aa');
  }
  ctx.restore();
}
function rainLevels(plan,q,original,final) {
  const levels=Float32Array.from(original);
  for(const {t,start,end} of plan.tracks) {
    levels[t.x]+=rainTween(q,start,start+.045);
    levels[t.tx]-=rainTween(q,end-.035,end+.025);
  }
  for(let x=0;x<W;x++)levels[x]=clamp(levels[x],Math.min(original[x],final[x]),Math.max(original[x],final[x]));
  return levels;
}

// Open a strip of the actual exposed face as parcels leave. Reveal the actual
// deposited face from below as the parcel arrives. No vertical exaggeration.
function runoffBanks(dc,oldGround,newGround,levels) {
  const old=oldGround.tops,newer=newGround.tops;
  function copy(canvas,x,y,w,h) {
    if(h>.03)dc.drawImage(canvas,x,y,w,h,x,y,w,h);
  }
  for(let col=0;col<W;col++) {
    const near=clamp(col-1,0,W-1),far=clamp(col+1,0,W-1);
    if(old[col]===newer[col] && old[near]===newer[near] && old[far]===newer[far])continue;
    for(let x=Math.ceil(col*G);x<Math.ceil((col+1)*G);x+=2) {
      const width=Math.min(2,Math.ceil((col+1)*G)-x);
      const px=x+width/2, a=rainLevel(old,px),b=rainLevel(newer,px);
      if(Math.abs(a-b)<.12)continue;
      const top=Math.max(0,Math.floor(Math.min(a,b))-9),bot=Math.min(HEIGHT,Math.ceil(Math.max(a,b))+3);
      const cut=clamp(rainLevel(levels,px),top,bot);
      dc.clearRect(x,top,width,bot-top);
      copy(b>a?newGround.canvas:oldGround.canvas,x,top,width,cut-top);
      copy(b>a?oldGround.canvas:newGround.canvas,x,cut,width,bot-cut);
    }
  }
}

function runoffScene(ctx,plan,q,levels,world) {
  if(q<=.015)return;
  const wet=rainTween(q,.025,.21)*(1-rainTween(q,.82,1)*.91);
  const level=x=>rainLevel(levels,x);
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  // Rain darkens the band that actually supplied the transported grains.
  // The wet margin follows the active cut as the upper slope retreats.
  for(const [col,moves] of plan.sources) {
    const x=col*G,tx=x+G, y=level(x), ty=level(tx);
    const changed=moves.reduce((sum,m)=>sum+rainTween(q,m.start,m.start+.07),0);
    const deep=2.5+wet*(3.7+Math.min(3,changed)*1.75);
    const wash=ctx.createLinearGradient(0,(y+ty)/2-2,0,(y+ty)/2+deep);
    wash.addColorStop(0,'rgba(67,64,48,'+wet*.66+')');wash.addColorStop(.55,'rgba(78,65,45,'+wet*.43+')');
    wash.addColorStop(1,'rgba(80,64,42,0)');
    path(ctx,[[x,y],[tx,ty],[tx,ty+deep],[x,y+deep]],wash);
  }
  const flow=new Float32Array(W),waters=new Float32Array(W);
  for(const {t,start,end} of plan.tracks) {
    const d=Math.sign(t.tx-t.x),waterStart=start-.085,waterEnd=end-.055;
    const front=clamp((q-waterStart)/(waterEnd-waterStart));
    if(q<=waterStart)continue;
    const last=t.x+d*Math.floor(Math.abs(t.tx-t.x)*front);
    const recede=1-rainTween(q,end+.06,.94);
    for(let x=t.x;x!==last+d;x+=d)flow[x]+=recede;
    waters[t.tx]=Math.max(waters[t.tx],rainTween(q,waterEnd-.025,waterEnd+.025)*(1-rainTween(q,.78,.975)));
  }
  // Connected sheets deepen where multiple true trickles share a corridor.
  for(let col=0;col<W;col++) {
    if(flow[col]<=.01)continue;
    const x=col*G,tx=x+G,y=level(x),ty=level(tx);
    const h=Math.min(4.9,.68+Math.sqrt(flow[col])*1.13);
    const opacity=clamp(flow[col],0,1);
    ctx.globalAlpha=opacity*.89;
    path(ctx,[[x,y+.65],[tx,ty+.65],[tx,ty-h],[x,y-h]],'#778979');
    ctx.globalAlpha=opacity*.68;
    path(ctx,[[x,y+.3],[tx,ty+.3],[tx,ty-h*.58],[x,y-h*.58]],'#ac925f');
  }
  ctx.globalAlpha=1;
  // The water front arrives first. Sediment follows as short diffuse slugs
  // with individual mineral grains, decelerating on the last apron.
  const tones=soils[world.siteId]||soils.terrace;
  for(const {t,start,end} of plan.tracks) {
    const d=Math.sign(t.tx-t.x),dist=Math.abs(t.tx-t.x)*G,w=(q-start)/(end-start);
    if(w<=0 || w>=1.08)continue;
    const src=(t.x+.5)*G,v=hash(t.origin,23,71);
    for(let j=0;j<9;j++) {
      const u=clamp((w-j*.012)/.94);
      if(u<=0 || u>=1)continue;
      const speed=u+.24*Math.sin(Math.PI*u)/Math.PI;
      const x=src+d*dist*speed, row=clamp(Math.floor(x/G),0,W-1);
      const thickness=Math.min(4.9,.68+Math.sqrt(flow[row])*1.13);
      const y=level(x)-thickness*(.23+hash(t.origin,j,27)*.48);
      const radius=.54+hash(j,t.origin,31)*.94;
      ctx.globalAlpha=Math.min(1,u*16,(1-u)*13);
      if(j===3 || j===6)ellipse(ctx,x,y,2+v*2.8,thickness*.29,'rgba(165,125,73,.63)',.04*d);
      const ch=tones[t.material];
      ellipse(ctx,x,y,radius,radius*.61,'rgb('+ch.map((c,k)=>Math.min(255,c+[39,34,18][k])).join(',')+')',d*.21);
      if(j%3===0)ellipse(ctx,x-d*.45,y-.53,radius*.62,.31,'#e2d1a1');
    }
  }
  ctx.globalAlpha=1;
  // The silt can illuminate only the cells that actually retained this
  // mineral. A temporary receiver subsequently scoured out stays bare.
  for(const [col,moves] of plan.sinks) {
    const x=col*G;
    for(const {t,end} of moves) {
      if(world.cells[t.ty*W+col]?.origin!==t.origin)continue;
      const received=rainTween(q,end-.02,end+.10);
      if(!received)continue;
      const row=t.ty*G, base=Math.max(row,level(x+G*.5)),bottom=row+G-.12;
      if(base>=bottom)continue;
      const dry=rainTween(q,.71,.96),ch=tones[t.material];
      ctx.save();ctx.beginPath();ctx.rect(x,base,G,bottom-base);ctx.clip();
      ctx.globalAlpha=received*(.43+.31*dry);
      const strip=ctx.createLinearGradient(0,row,0,row+G);
      strip.addColorStop(0,'rgb('+ch.map((c,k)=>Math.min(255,c+[27,30,21][k]*dry)).join(',')+')');
      strip.addColorStop(1,'rgba(179,150,103,.11)');
      ctx.fillStyle=strip;ctx.fillRect(x,row,G,G);
      for(let j=0;j<11;j++) {
        const px=x+hash(t.origin,j,282)*G,py=row+hash(t.origin,j,513)*G;
        ellipse(ctx,px,py,.53+hash(j,t.origin,411)*1.15,.22,
          j%3?'#d2b487':'#87724f',.07*Math.sin(col*.36));
      }
      ctx.restore();
    }
    const water=waters[col];
    if(water>.01) {
      const y=level(x),ty=level(x+G),h=water*(1.1+Math.min(2.8,moves.length*1.2));
      ctx.globalAlpha=water*.80;
      path(ctx,[[x,y],[x+G,ty],[x+G,ty-h],[x,y-h]],'#adba9e');
      ctx.globalAlpha=water*.83;
      path(ctx,[[x+G*.12,y*.86+ty*.14-h*.79],[x+G*.73,y*.27+ty*.73-h*.76]],'','#e5e2be',.78);
    }
    ctx.globalAlpha=1;
  }
  ctx.restore();
}

function replayParticles(ctx,frame,progress,world,ground,previousGround,runoff,levels) {
  const all=frame.transfers || [];
  if(!all.length)return;
  if(frame.type==='wind') {driftingSand(ctx,frame,progress,ground,previousGround,world);return;}
  const colors=materialColors(world), rain=frame.type==='rain';
  const interior=all.filter(p=>p.route==='underfloor' && p.path?.length>=2);
  underfloorTrails(ctx,interior,progress,colors,rain);
  if(runoff){runoffScene(ctx,runoff,progress,levels,world);return;}
  const moves=all.filter(p=>p.route!=='underfloor');
  if(!moves.length || progress<=.02 || progress>=.94)return;
  const n=Math.min(rain?16:23,moves.length);
  function surfaceHeight(x) {
    const u=clamp(x/G-.5,0,W-1), i=Math.floor(u), f=u-i;
    const sample=g=>g.tops[i]*(1-f)+g.tops[Math.min(W-1,i+1)]*f;
    const a=sample(ground), b=previousGround?sample(previousGround):a;
    return (b+(a-b)*progress)*G-1.2;
  }
  ctx.save();ctx.lineCap='round';
  for(let i=0;i<n;i++) {
    const p=moves[Math.floor(i*moves.length/n)];
    if(!Number.isFinite(p.tx) || !Number.isFinite(p.ty))continue;
    const seed=Math.round(p.x*19+p.tx*53), v=hash(i,p.y,seed);
    const start=.025+.55*hash(i,p.ty,seed+81), duration=.20+v*.22;
    const q=(progress-start)/duration;
    if(q<=0 || q>=1)continue;
    const ease=rain?q:Math.pow(q,1.45);
    const ripple=Math.sin(q*Math.PI);
    let px=(p.x+.25+v*.45+(p.tx-p.x)*ease)*G;
    let py=(p.y+.32+hash(i,9,seed)*.38+(p.ty-p.y)*ease)*G;
    if(p.path?.length>=2) {
      [px,py]=grainOnPath(p.path,ease);
    } else if(frame.type==='burrow' && frame.path?.length) {
      const a=frame.path.findIndex(v=>v.x===p.x && v.y===p.y);
      const b=frame.path.findIndex(v=>v.x===p.tx && v.y===p.ty);
      if(a>=0 && b>=0 && a!==b) {
        const route=frame.path.slice(Math.min(a,b),Math.max(a,b)+1);
        [px,py]=grainOnPath(a>b?route.reverse():route,ease);
      }

    } else if(frame.type==='stabilize' || frame.type==='slump') {
      py=surfaceHeight(px)+.2+v;
    }
    ctx.globalAlpha=Math.min(1,q*8,(1-q)*8);
    if(rain && !p.path) {
      // A narrow, discontinuous wash of water and silt follows the contour.
      // Its tails follow the same surface profile as their heads.
      const sign=Math.sign(p.tx-p.x)||1;
      const len=Math.min(Math.abs(p.tx-p.x)*G*q,3+v*11);
      const line=[];
      for(let k=0;k<5;k++) {
        const x=px-sign*len*k/4;
        line.push([x,surfaceHeight(x)-.45*hash(i,k,seed)]);
      }
      path(ctx,line,'','rgba(109,137,128,.48)',.63+v*.67);
      for(let j=0;j<4;j++) {
        const x=px-sign*len*(hash(i,j,seed)*.9);
        const y=surfaceHeight(x)-.55+hash(j,i+5,seed)*1.6;
        const size=.55+.8*hash(i+j,j+7,seed);
        ellipse(ctx,x,y,size,size*.58,colors[p.material]||'#ac855a',q+.17*j);
        if(j===0)ellipse(ctx,x-.15,y-.36,size*.43,.3,'#e9d9ae');
      }
    } else {
      const radius=(p.material===4?3.1:1.4+v*1.4)*(.85+.15*ripple);
      ctx.save();ctx.translate(px,py);ctx.rotate(v*.8+q*(v-.5));
      path(ctx,[[-radius,-radius*.13],[-radius*.49,-radius*.63],[radius*.48,-radius*.41],
        [radius,radius*.22],[radius*.19,radius*.60],[-radius*.68,radius*.35]],
        colors[p.material]||'#9b754b');
      if(v>.68)path(ctx,[[-radius*.55,-radius*.36],[radius*.22,-radius*.46]],'','rgba(227,197,148,.50)',.52);
      ctx.restore();
    }
  }
  ctx.restore();
}
function handTool(ctx,tool,x,y,angle,opacity=1,load=[],palette=[]) {
  if(!['shovel','trowel','backfill'].includes(tool))return;
  const aspect=displayAspect(ctx);
  ctx.save();ctx.translate(x,y);ctx.scale(aspect,1/aspect);ctx.rotate(angle);ctx.scale(tool==='trowel'?.88:1,tool==='trowel'?.88:1);
  ctx.globalAlpha=opacity;ctx.lineJoin='round';ctx.lineCap='round';
  const wood='#be905b', woodEdge='#564936', iron='#98a6a0', edge='#3f5049';
  const length=tool==='trowel'?24:40;
  const stem=tool==='backfill'?-5:-9;
  path(ctx,[[-1.5,stem],[-1.45,-length],[1.6,-length],[1.75,stem]],wood,woodEdge,.9);
  path(ctx,[[-.8,-length+1],[-.65,stem-1]],'','#e5c393',.72);
  if(tool==='shovel') {
    ctx.beginPath();ctx.moveTo(0,.5);ctx.quadraticCurveTo(-8,-4,-8,-11.8);ctx.lineTo(-7,-16);
    ctx.quadraticCurveTo(-2,-13,0,-14.3);ctx.quadraticCurveTo(3,-13,7,-16);
    ctx.lineTo(8,-11.8);ctx.quadraticCurveTo(7,-4,0,.5);ctx.closePath();ctx.fillStyle=iron;ctx.fill();
    ctx.strokeStyle=edge;ctx.lineWidth=1.2;ctx.stroke();
    path(ctx,[[.2,-1],[2.3,-9],[1.5,-14],[-.6,-14]],'#71837c');
    path(ctx,[[-6.3,-10.9],[-5.3,-6.9],[-1.4,-2.5]],'','#d4d6bd',.84);
    ctx.strokeStyle=woodEdge;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,-length+1);ctx.lineTo(-4.8,-length-5);
    ctx.quadraticCurveTo(-6,-length-7,0,-length-7);ctx.quadraticCurveTo(6,-length-7,4.8,-length-5);
    ctx.closePath();ctx.stroke();ctx.strokeStyle=wood;ctx.lineWidth=1.55;ctx.stroke();
  } else if(tool==='backfill') {
    path(ctx,[[-11,-5],[11,-5],[11,-3],[-11,-3]],iron,edge,.9);
    for(let i=-9;i<=9;i+=4.5)path(ctx,[[i,-3],[i+.2,0],[i-1.0,1.4]],'',edge,1.3);
    path(ctx,[[-2.4,-36],[-2.2,-43],[2.4,-43],[2.1,-36]],wood,woodEdge,.9);
  } else {
    path(ctx,[[0,1],[-5.3,-7.3],[-5.8,-12.2],[5.3,-12],[4.5,-7.3]],iron,edge,1.05);
    path(ctx,[[-.2,-1],[1,-9]],'','#d6d8bd',.85);
    path(ctx,[[-2.6,-17],[-2.7,-27],[-1.7,-29],[2,-29],[2.8,-27],[2.4,-17]],wood,woodEdge,.9);
  }
  if(load.length) {
    const grains=Math.min(18,Math.ceil(Math.sqrt(load.length)*1.8));
    for(let j=0;j<grains;j++) {
      const parcel=load[Math.floor(j*load.length/grains)];
      const tone=palette[parcel.cell?.material??parcel.material]||'#957049';
      const fx=(j%5-2)*2.5, fy=-6-Math.floor(j/5)*2.6;
      ellipse(ctx,fx,fy,2.8,2.05,tone,j*.27);
      ellipse(ctx,fx-.6,fy-.7,.65,.34,'rgba(236,211,164,.76)');
    }
  }
  ctx.restore();
}

function coffinShape(ctx,box,yShift,ghost,opacity=1) {
  if(!box)return;
  const x=box.x*G, y=box.y*G+yShift, w=box.w*G, h=box.h*G;
  const start=box.offsets?.[0]??0, end=box.offsets?.[box.w-1]??0;
  ctx.save();ctx.translate(x,y+start*G);ctx.transform(1,(end-start)/(box.w-1||1),0,1,0,0);
  ctx.globalAlpha=opacity;ctx.lineWidth=1.3;ctx.lineJoin='round';
  if(ghost) {
    ctx.fillStyle='rgba(226,215,171,.25)';ctx.strokeStyle='#f5edce';
    ctx.fillRect(.5,.6,w-1,h-1.2);ctx.strokeRect(.5,.6,w-1,h-1.2);
    ctx.globalAlpha*=.60;
    ctx.strokeRect(G,G,w-2*G,h-2*G);
    ctx.globalAlpha=opacity;
    paintBurial(ctx,box,null,true);
  } else {
    ctx.fillStyle='#574530';ctx.fillRect(0,0,w,h);
    paintBurial(ctx,box,null);
    ctx.strokeStyle='#563e2c';ctx.fillStyle='#a97d4c';
    for(const [bx,by,bw,bh] of [[0,0,w,G],[0,h-G,w,G],[0,G,G,h-2*G],[w-G,G,G,h-2*G]]) {
      ctx.fillRect(bx,by,bw,bh);ctx.strokeRect(bx,by,bw,bh);
    }
    for(const yy of [2,h-G+2]) {
      path(ctx,[[2,yy],[w*.3,yy+.7],[w*.62,yy-.1],[w-2,yy+.6]],'','#dbaf77',.8);
    }
  }
  ctx.restore();
}

function overlays(ctx,options,time,world,view) {
  const {sample,stroke,hover,tool,particles=[]}=options;
  if(tool==='coffin' && options.coffinPreview)coffinShape(ctx,options.coffinPreview,0,true);
  if(world.coffin && Number.isFinite(options.placedAt)) {
    const u=clamp((time-options.placedAt)/390);
    if(u<1 && u>=0)coffinShape(ctx,world.coffin,-(1-u)*(1-u)*21,false,1-u*.12);
  }
  if(options.phase==='build' && tool==='shovel') {
    const blade=stroke?.live || options.hoverProbe;
    const tip=blade?.status==='air'&&!stroke?hover:blade?.tip;
    if(tip) {
      const direction=blade.direction || 1, blocked=blade.status==='blocked';
      const x=(tip.x+.5)*G,y=(tip.y+(blade.status==='air'?0:.2))*G;
      const angle=direction*(blocked?.23:blade.load?.length?.60:.43);
      const load=blade.load || [], palette=materialColors(world);
      if(load.length) {
        const now=stroke.trail.at(-1).time;
        const lift=clamp((time-now)/230);
        for(let i=Math.max(0,load.length-14);i<load.length;i++) {
          const parcel=load[i];
          const amount=clamp(.28+lift+(i%4)*.11);
          const sx=(parcel.x+.5)*G,sy=(parcel.y+.2)*G;
          ellipse(ctx,sx+(x-sx)*amount,sy+(y-sy)*amount-6*Math.sin(amount*Math.PI),
            1.15,1.05,palette[parcel.cell.material]);
        }
      }
      handTool(ctx,tool,x,y,angle,blocked?.76:1,load,palette);
    }
    const aim=options.aim || stroke?.aim;
    if(aim && Number.isFinite(aim.x) && Number.isFinite(aim.y)) {
      const x=(aim.x+.5)*G,y=(aim.y+.95)*G;
      ellipse(ctx,x,y,7.8,1.55,'rgba(43,37,26,.57)');
      path(ctx,[[x-5.5,y-.4],[x-.7,y-1.35],[x+5,y-.65]],'','rgba(248,221,170,.90)',1.15);
    }
  } else if(sample && options.phase==='survey') {
    const x=(sample.x+.5)*G,y=(sample.y+.5)*G;
    ellipse(ctx,x,y,2.25/view.scale,2.25/view.scale,'#392f25d9');
    ellipse(ctx,x,y,1.45/view.scale,1.45/view.scale,'#fcf0cf');
  }
  const colors=soils[world.siteId]||soils.terrace;
  for(const p of particles) {
    const q=clamp((time-(p.started??time))/500);
    if(q>=1)continue;
    const lx=p.launchX??p.x, ly=p.launchY??p.y;
    const t=p.falling||p.pour?q*q:q;
    const x=(lx+(p.tx-lx)*t+.5)*G;
    const lift=p.falling||p.pour?0:clamp(Math.abs(p.tx-lx)*G*.4,9,72);
    const y=(ly+(p.ty-ly)*t+.5)*G-lift*4*q*(1-q);
    const tint=colors[p.material]||colors[0];
    const size=p.falling?2.2:1.5+hash(p.x,p.y,p.tx)*1.85;
    ellipse(ctx,x,y,size,size*.76,'rgb('+tint.join(',')+')',q*Math.PI);
    ellipse(ctx,x-.6,y-.5,size*.32,.5,'rgba(239,214,162,.66)',q*Math.PI);
  }
}

export function createRenderer(canvas) {
  const ctx=canvas.getContext('2d',{alpha:false});
  const motionPreference=window.matchMedia('(prefers-reduced-motion: reduce)');
  let seed,sky,tex,lastWorld,revision,lastGround,preCoffin,placementRevision;
  let datum=26*G, dissolve;
  const cache=new WeakMap();
  let lastWidth=-1,lastHeight=-1, surveySamples=[];
  function setSurveySamples(samples) {
    surveySamples = samples;
  }
  function viewport(width,height) {
    const scale=width/WIDTH;
    const span=width/scale, depth=height/scale, left=(WIDTH-span)/2;
    let top=datum-depth*.486;
    if (surveySamples.length) {
      const rows = surveySamples.map(sample => (sample.y + .5) * G);
      const inset = Math.min(7, height / 4) / scale;
      const minimum = Math.max(...rows) + inset - depth;
      const maximum = Math.min(...rows) - inset;
      // Keep already locked cells in the visible section after a resize,
      // including when the survey readout moves below the scene.
      if (minimum <= maximum) top = Math.max(minimum, Math.min(top, maximum));
    }
    return {scale,left,right:left+span,top,bottom:top+depth,span};
  }
  function currentView() {
    const r=canvas.getBoundingClientRect();
    return viewport(Math.max(1,r.width),Math.max(1,r.height));
  }
  function groundFor(world) {
    let stored=cache.get(world);
    if(!stored || stored.revision!==world.revision) {
      stored={revision:world.revision,ground:makeGround(world,tex,seed)};
      cache.set(world,stored);
    }
    return stored.ground;
  }
  function draw(world,options={}) {
    if(!world?.cells) return;
    const rect=canvas.getBoundingClientRect();
    const w=Math.max(1,rect.width), h=Math.max(1,rect.height);
    const ratio=Math.min(2,window.devicePixelRatio || 1), pw=Math.max(1,Math.round(w*ratio)), ph=Math.max(1,Math.round(h*ratio));
    if(pw!==lastWidth || ph!==lastHeight) {
      canvas.width=pw;canvas.height=ph;lastWidth=pw;lastHeight=ph;
    }
    const numericSeed=seedNumber(world.seed);
    if(numericSeed!==seed || !tex) {seed=numericSeed;sky=makeSky(world);datum=sky.horizonY;tex=texture(seed);}
    const time=options.time??performance.now();
    if(lastWorld===world && lastGround && !lastGround.hasCoffin && world.coffin && time-options.placedAt<390) {
      preCoffin=lastGround;placementRevision=world.revision;
    }
    if(!world.coffin || world.revision!==placementRevision || time-options.placedAt>=390)preCoffin=null;
    if(world!==lastWorld || revision!==world.revision || !lastGround) {
      lastGround=groundFor(world);lastWorld=world;revision=world.revision;
    }
    const progress=clamp(options.progress??1);
    const previous=options.previousWorld && options.frame?groundFor(options.previousWorld):null;
    const runoff=localRainPlan(options.frame);
    const rainSurface=runoff?rainLevels(runoff,progress,previous?.tops||lastGround.tops,lastGround.tops):null;
    const view=viewport(w,h), sx=pw/w, sy=ph/h;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.save();
    ctx.setTransform(view.scale*sx,0,0,view.scale*sy,-view.left*view.scale*sx,-view.top*view.scale*sy);
    const light=landscape(ctx,sky,view,runoff?'runoff':options.frame?.type??'day',progress,seed);
    // Tall viewports continue into dim bedrock below the working section.
    if(view.bottom>HEIGHT+.2) {
      const depth=view.bottom-HEIGHT;
      ctx.save();ctx.translate(0,HEIGHT);ctx.scale(1,-1);
      const sample=Math.min(105,depth);
      ctx.drawImage(lastGround.canvas,0,HEIGHT-sample,WIDTH,sample,view.left,-depth,view.span,depth+.5);
      ctx.restore();
      const g=ctx.createLinearGradient(0,HEIGHT,0,view.bottom);
      g.addColorStop(0,'rgba(37,37,32,.02)');g.addColorStop(.48,'rgba(45,42,34,.69)');g.addColorStop(1,'#38372d');
      ctx.fillStyle=g;ctx.fillRect(view.left,HEIGHT,view.span,depth);
    }
    ctx.save();ctx.beginPath();ctx.rect(0,view.top,WIDTH,HEIGHT-view.top);ctx.clip();
    const prev=options.previousWorld;
    if(prev && options.frame && progress<.88) {
      const previousGround=groundFor(prev);
      const k=clamp((progress-.07)/.80);
      if(options.frame.type==='roots' || options.frame.type==='burrow') {
        ctx.drawImage(previousGround.canvas,0,0);
        const start=(options.frame.source?.y??20)*G;
        const target=start+G*27;
        ctx.save();ctx.beginPath();ctx.rect(0,view.top,WIDTH,start+(target-start)*k-view.top);ctx.clip();
        ctx.drawImage(lastGround.canvas,0,0);ctx.restore();
      } else {
        dissolve ||= makeLayer();
        const dc=dissolve.getContext('2d'), ease=k*k*(3-2*k);
        dc.clearRect(0,0,WIDTH,HEIGHT);dc.globalAlpha=1-ease;dc.drawImage(previousGround.canvas,0,0);
        dc.globalCompositeOperation='lighter';dc.globalAlpha=ease;dc.drawImage(lastGround.canvas,0,0);
        dc.globalCompositeOperation='source-over';dc.globalAlpha=1;
        if(runoff)runoffBanks(dc,previousGround,lastGround,rainSurface);
        ctx.drawImage(dissolve,0,0);
      }
    } else ctx.drawImage((preCoffin || lastGround).canvas,0,0);
    drawRootSystems(ctx,world,prev,options.frame,progress);
    drawPlants(ctx,{world,previousWorld:prev,frame:options.frame,progress,time,view,ground:lastGround,seed});
    drawDung(ctx,world,lastGround,options.frame,progress,prev);
    if(options.frame) {
      localActivity(ctx,options.frame,progress,lastGround,seed);
      if(options.frame.type==='overbank')drawOverbank(ctx,options.frame,progress,lastGround,previous);
      else replayParticles(ctx,options.frame,progress,world,lastGround,previous,runoff,rainSurface);
    }
    ctx.restore();
    ctx.save();
    if(runoff)ctx.globalAlpha=.72;
    drawWeather(ctx,{view,frame:options.frame,progress,time,ground:runoff?{tops:rainSurface}:lastGround,seed,reducedMotion:motionPreference.matches});
    ctx.restore();
    if(light.night>.01) {
      const shade=ctx.createLinearGradient(0,view.top,0,view.bottom);
      shade.addColorStop(0,'rgba(21,44,63,'+light.night*.02+')');
      shade.addColorStop(.42,'rgba(22,42,57,'+light.night*.43+')');
      shade.addColorStop(1,'rgba(34,40,45,'+light.night*.21+')');
      ctx.fillStyle=shade;ctx.fillRect(view.left,view.top,view.span,view.bottom-view.top);
    }
    overlays(ctx,options,time,world,view);
    ctx.restore();
  }
  function point(event) {
    const r=canvas.getBoundingClientRect(), v=currentView();
    const dx=event.clientX-r.left,dy=event.clientY-r.top;
    const mx=v.left+dx/v.scale,my=v.top+dy/v.scale;
    if(dx<0 || dx>=r.width || dy<0 || dy>=r.height || mx<0 || mx>=WIDTH || my>=HEIGHT)return null;
    return {x:mx/G,y:my/G};
  }
  function project(x, y) {
    const view = currentView();
    return { x: (x * G - view.left) * view.scale, y: (y * G - view.top) * view.scale };
  }
  return {draw, point, project, setSurveySamples};
}
