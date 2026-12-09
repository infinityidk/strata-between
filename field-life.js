// Field coordinates match the terrain renderer. Weather extends past the
// sample transect; biological remains are confined to modeled plant sites.
const GRID = 6.25;
const TAU = Math.PI * 2;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const frac = x => x - Math.floor(x);

function smooth(a, b, t) {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
}

function hash(a, b, seed) {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function valueNoise(x, salt, seed) {
  const left = Math.floor(x);
  const t = smooth(0, 1, x - left);
  return hash(left, salt, seed) * (1 - t) + hash(left + 1, salt, seed) * t;
}

function bounds(view) {
  return {left:view?.left ?? 0, right:view?.right ?? 1000, top:view?.top ?? 0,
    bottom:view?.bottom ?? 500};
}

function soilTop(ground, x) {
  const tops = ground.tops;
  const gridX = clamp(Math.floor(x / GRID), 0, tops.length - 1);
  return tops[gridX] * GRID;
}

function clipAir(ctx, ground, box) {
  ctx.beginPath();
  ctx.moveTo(box.left, box.top);
  ctx.lineTo(box.right, box.top);
  ctx.lineTo(box.right, soilTop(ground, box.right));
  const lo = Math.max(0, Math.floor(box.left / GRID));
  const hi = Math.min(ground.tops.length - 1, Math.floor(box.right / GRID));
  for (let col = hi; col >= lo; --col) {
    const edge = clamp((col + 1) * GRID, box.left, box.right);
    const y = ground.tops[col] * GRID;
    ctx.lineTo(edge, y);
    ctx.lineTo(clamp(col * GRID, box.left, box.right), y);
  }
  ctx.lineTo(box.left, soilTop(ground, box.left));
  ctx.closePath(); ctx.clip();
}

// Long, uneven banks have a darker underside, broken by lower moving wisps.
// Their profile is tied to world x, so panning doesn't move the clouds.
function cloudBank(ctx, box, headroom, drift, seed, layer) {
  const edge = x => {
    const u = x + drift * (layer ? 1.34 : .78);
    const large = valueNoise(u / (128 + 23 * layer), 14 + layer, seed);
    const tuft = valueNoise(u / 34, 31 + layer, seed);
    return box.top + headroom * ((layer ? .055 : .13) + .18 * large + .075 * tuft);
  };
  const first = Math.floor((box.left - 32) / 9) * 9;
  const end = box.right + 18;
  const cloud = ctx.createLinearGradient(0, box.top, 0, box.top + headroom * .41);
  cloud.addColorStop(0, layer ? 'rgba(55,73,74,.66)' : 'rgba(84,107,104,.56)');
  cloud.addColorStop(.64, layer ? 'rgba(72,88,87,.72)' : 'rgba(97,114,110,.66)');
  cloud.addColorStop(1, layer ? 'rgba(119,132,122,.68)' : 'rgba(151,151,131,.49)');
  ctx.beginPath(); ctx.moveTo(first, box.top - 2); ctx.lineTo(end, box.top - 2);
  for (let x=end; x>=first-9; x-=9) ctx.lineTo(x, edge(x));
  ctx.closePath(); ctx.fillStyle=cloud; ctx.fill();
  // The short lower edges slide at a different speed to the main ceiling.
  ctx.strokeStyle='rgba(187,189,161,.22)'; ctx.lineWidth=1.2;
  ctx.beginPath();
  for(let tile=Math.floor(box.left/115)-1;tile<=Math.floor(box.right/115)+1;tile++){
    const x=tile*115+hash(tile,43+layer,seed)*42-drift*.12;
    const y=edge(x)+3;
    ctx.moveTo(x,y);ctx.bezierCurveTo(x+12,y+3,x+24,y+2,x+40,y-1);
  }
  ctx.stroke();
}

function rainCurtain(ctx, box, headroom, drift, seed, direction) {
  const span=200, y0=box.top+headroom*.12;
  for(let tile=Math.floor((box.left+drift)/span)-1;tile<=Math.floor((box.right+drift)/span)+1;tile++){
    const x=tile*span+hash(tile,83,seed)*85-drift;
    const breadth=48+hash(tile,85,seed)*74;
    const length=headroom*(.85+.17*hash(tile,88,seed));
    const grad=ctx.createLinearGradient(x,y0,x+breadth*.8,y0+length*.12);
    grad.addColorStop(0,'rgba(108,134,136,0)');
    grad.addColorStop(.4,'rgba(122,146,145,.14)');
    grad.addColorStop(1,'rgba(149,163,153,0)');
    const shear=direction*length*.29;
    ctx.beginPath();ctx.moveTo(x,y0);ctx.lineTo(x+breadth,y0);ctx.lineTo(x+breadth+shear,y0+length);ctx.lineTo(x+shear,y0+length);
    ctx.closePath();ctx.fillStyle=grad;ctx.fill();
  }
}

function rainLines(ctx, box, headroom, clock, wind, seed, reduced) {
  const maxY=Math.min(box.bottom,box.top+Math.max(headroom*1.85,165));
  const span=maxY-box.top+30, tileWidth=110;
  const layers=[
    [14,.54,4.0,.50,'rgba(207,219,201,.30)'],
    [12,.80,6.1,.77,'rgba(217,230,214,.52)'],
    [6,1.06,8.4,1.00,'rgba(232,236,213,.64)']
  ];
  for(let layer=0;layer<layers.length;layer++){
    const [density,speed,length,line,color]=layers[layer];
    ctx.strokeStyle=color;ctx.lineWidth=line; ctx.beginPath();
    const first=Math.floor((box.left-40)/tileWidth),last=Math.floor((box.right+40)/tileWidth);
    for(let tile=first;tile<=last;tile++)for(let i=0;i<(reduced?density*.6:density);i++){
      const id=tile*31+i, phase=frac(hash(id,192+layer,seed)+clock*speed/span);
      const y=box.top-13+phase*span;
      const x=tile*tileWidth+frac(hash(id,129+layer,seed)-phase*wind*span/tileWidth)*tileWidth;
      const len=length*(.72+.48*hash(id,253,seed));
      ctx.moveTo(x,y);ctx.lineTo(x-len*wind,y+len);
    }
    ctx.stroke();
  }
}

function surfaceSplashes(ctx, box, ground, clock, seed, reduced) {
  const spacing=reduced?66:29;
  ctx.lineWidth=.72;ctx.strokeStyle='rgba(222,231,205,.78)';ctx.beginPath();
  const last=Math.min(ground.tops.length*GRID,box.right);
  for(let j=Math.floor(Math.max(0,box.left)/spacing);j*spacing<last;j++){
    const q=frac(clock*.0064+hash(j,310,seed));
    if(q>.55)continue;
    const x=clamp(j*spacing+hash(j,42,seed)*spacing,0,ground.tops.length*GRID-.1);
    const y=soilTop(ground,x)-.6,spread=.4+q*4,lift=1.75*Math.sin(q/.55*Math.PI);
    ctx.moveTo(x-spread*.45,y-lift*.65);ctx.lineTo(x-spread,y-lift);
    ctx.moveTo(x+spread*.45,y-lift*.65);ctx.lineTo(x+spread,y-lift);
  }
  ctx.stroke();
}

function gustAt(frame,p,x) {
  const kind=frame?.type;
  if(kind!=='rain'&&kind!=='wind')return 0;
  const direction=kind==='rain'?-1:(frame.direction<0?-1:1);
  const upwind=direction>0?x/1000:1-x/1000;
  const envelope=smooth(0,.095,p)*(1-smooth(.79,1,p));
  // Two gusts propagate across the actual transect. Adjacent stems bend
  // together; a stem downwind only responds after the front reaches it.
  const crest=(arrival,spread)=>Math.exp(-(((p-arrival)/spread)**2));
  const breeze=kind==='wind'?.54:.22, impulse=kind==='wind'?2.08:1.5;
  return direction*envelope*(breeze+impulse*crest(.06+.48*upwind,.13)+.97*crest(.42+.31*upwind,.12));
}

function windAir(ctx, box, ground, dir, progress, seed, reduced) {
  const phase=reduced?.48:progress;
  const airHeight=Math.max(28,soilTop(ground,(box.left+box.right)/2)-box.top);
  const clock=phase*(.86+.14*smooth(.12,.66,phase));
  ctx.save();clipAir(ctx,ground,box);
  // Distant horizontal wisps travel more slowly than the foreground chaff.
  for(let i=Math.floor((box.left-125)/230);i<=Math.floor((box.right+125)/230);i++){
    const start=i*230+hash(i,193,seed)*84+dir*94*clock;
    const length=34+hash(i,175,seed)*42;
    const y=box.top+airHeight*(.14+.28*hash(i,113,seed));
    for(let j=0;j<2;j++){
      const x=start+j*dir*9,dy=y+2.4*j;
      ctx.beginPath();ctx.moveTo(x,dy);
      ctx.bezierCurveTo(x+dir*length*.25,dy-.6,x+dir*length*.75,dy-3,x+dir*length,dy-1.3);
      ctx.bezierCurveTo(x+dir*length*.72,dy+.5,x+dir*length*.29,dy+1,x,dy);ctx.closePath();
      ctx.fillStyle=j?'rgba(223,228,197,.23)':'rgba(241,235,208,.53)';ctx.fill();
    }
  }
  // Track separate seedheads and blades in the foreground. They roll and
  // turn as they cross the grass line; unlike sand, these remain airborne.
  const spacing=115, sweep=244;
  for(let i=Math.floor((box.left-sweep)/spacing)-1;i<=Math.ceil((box.right+sweep)/spacing);i++){
    const drift=clock*(sweep+68*hash(i,78,seed));
    for(let j=0;j<2;j++) {
      const h=hash(i,j+29,seed), local=hash(i,j+51,seed);
      const x=i*spacing+hash(i,181,seed)*spacing*.64+dir*(drift+(j-.4)*13);
      if(x<box.left-12 || x>box.right+12)continue;
      const oscillation=Math.sin(clock*TAU*(.95+h*.67)+local*TAU);
      const y=soilTop(ground,x)-(j===0?11+local*24:26+local*48)-oscillation*(3+5*h);
      ctx.save();ctx.translate(x,y);ctx.scale(dir,1);
      ctx.rotate(-.19+oscillation*(.29+h*.54));
      const length=j===0?5.2+3.2*h:7.9+3.4*h;
      const width=(j===0?1.15:1.92)*(.37+.63*Math.abs(Math.cos(clock*7+i+h)));
      ctx.beginPath();ctx.moveTo(-length*.55,0);
      ctx.quadraticCurveTo(length*.02,-width*1.3,length*.51,-width*.22);
      ctx.quadraticCurveTo(length*.23,width*.9,-length*.55,0);
      ctx.fillStyle=j===0?'#7a7148':'#87713e';ctx.fill();
      ctx.strokeStyle='#e1c78a';ctx.lineWidth=.68;
      ctx.beginPath();ctx.moveTo(-length*.36,.02);ctx.lineTo(length*.34,-width*.25);ctx.stroke();
      if(j===0) {
        ctx.beginPath();ctx.moveTo(-length*.44,.05);
        ctx.quadraticCurveTo(-length*.72,-.57,-length*1.07,-.45-oscillation*.9);
        ctx.strokeStyle='#ab945f';ctx.lineWidth=.66;ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawWeather(ctx,{view,frame,progress=1,ground,seed=0,reducedMotion=false}) {
  if((frame?.type!=='rain'&&frame?.type!=='wind')||!ground?.tops?.length)return;
  const p=clamp(progress,0,1);
  const amount=smooth(0,.19,p)*(1-smooth(.74,1,p));
  if(amount<.001)return;
  const box=bounds(view);
  if(frame.type==='wind'){
    ctx.save();ctx.globalAlpha*=amount;
    windAir(ctx,box,ground,frame.direction<0?-1:1,p,seed,reducedMotion);
    ctx.restore();return;
  }
  const headroom=Math.max(35, soilTop(ground,(box.left+box.right)/2)-box.top);
  // The replay clock uses progress so pausing and seeking retain this scene.
  const clock=reducedMotion?95:p*590;
  const direction=-1;
  const drift=-direction*(reducedMotion?16:10+103*p);
  const wind=-direction*(.25+.30*smooth(.10,.46,p)*(1-smooth(.65,.95,p)));
  ctx.save();ctx.globalAlpha*=amount;clipAir(ctx,ground,box);
  const wash=ctx.createLinearGradient(0,box.top,0,box.top+headroom);
  wash.addColorStop(0,'rgba(54,75,87,.40)');wash.addColorStop(.62,'rgba(84,112,115,.26)');wash.addColorStop(1,'rgba(105,130,126,.11)');
  ctx.fillStyle=wash;ctx.fillRect(box.left,box.top,box.right-box.left,box.bottom-box.top);
  cloudBank(ctx,box,headroom,drift,seed,0);cloudBank(ctx,box,headroom,drift,seed,1);
  ctx.save();ctx.globalAlpha*=smooth(.08,.35,p);
  rainCurtain(ctx,box,headroom,drift,seed,direction);
  ctx.restore();
  if(!reducedMotion && p>.421 && p<.497){
    const glow=Math.sin((p-.421)/.076*Math.PI),fx=(frame.focus?.x??80)*GRID;
    const x=clamp(fx+(hash(1,14,seed)-.5)*125,35,965), y=box.top+headroom*.17;
    ctx.strokeStyle='rgba(246,236,184,'+(glow*.75)+')';ctx.lineWidth=1.25;ctx.beginPath();
    ctx.moveTo(x,y);ctx.lineTo(x-3,y+headroom*.065);ctx.lineTo(x+1,y+headroom*.058);ctx.lineTo(x-8,y+headroom*.145);ctx.stroke();
  }
  ctx.save();ctx.globalAlpha*=smooth(.13,.32,p)*(1-smooth(.72,.93,p));
  rainLines(ctx,box,headroom,clock,wind,seed,reducedMotion);
  surfaceSplashes(ctx,box,ground,clock,seed,reducedMotion);
  ctx.restore();
  ctx.restore();
}

function grass(ctx,x,y,size,seed,wind,maturity) {
  const height=clamp(35+size*8+hash(7,5,seed)*5,36,51);
  const greens=['#4b6141','#657642','#889151','#566e3f','#7d8d4e'];
  ctx.save();ctx.translate(x,y);
  // Each blade first emerges tightly folded, then unfurls in its own direction.
  for(let j=0;j<17;j++){
    const phase=hash(j,57,seed),order=hash(j,29,seed);
    const start=j===0?0:.06+.51*order;
    const grown=smooth(start,start+.39,maturity);
    if(grown<.015)continue;
    const fan=j===0?.04:(j%2?-1:1)*(.22+.77*phase);
    const long=height*(.44+.48*hash(j,61,seed))*grown;
    const opened=smooth(.08,1,grown),wide=(.72+phase*.78)*grown;
    const base=fan*(.5+size)*grown;
    const tx=base+fan*long*(.13+.66*opened)+wind*long*.23;
    const ty=-long*(1-Math.abs(fan)*.45*opened)/(1+Math.abs(wind)*.08);
    const bend=tx-base, mid=base+bend*.49;
    const arch=Math.min(ty-1.5,-long*(.91+.03*phase));
    ctx.fillStyle=greens[j%greens.length];
    ctx.beginPath();ctx.moveTo(base-wide*.52,.30);
    ctx.bezierCurveTo(base-wide*.35,-long*.37,mid-wide*.8,arch,tx,ty);
    ctx.bezierCurveTo(mid+wide,arch+wide*1.45,base+wide*.68,-long*.34,base+wide*.52,.30);
    ctx.closePath();ctx.fill();
    if(j%3===0){
      ctx.strokeStyle='rgba(206,198,126,.65)';ctx.lineWidth=.49;ctx.beginPath();ctx.moveTo(base,-1);
      ctx.quadraticCurveTo(base+bend*.14,-long*.58,mid+bend*.14,arch+1.4);ctx.stroke();
    }
  }
  // Raised jointed culms emerge later. Their hanging panicles share the bend
  // of each stem and have individually attached pairs of long-awned spikelets.
  for(let stem=0;stem<3;stem++){
    const start=.35+stem*.085,grown=smooth(start,start+.33,maturity);
    if(grown<.02)continue;
    const side=[-.54,.11,.66][stem]+(hash(stem,741,seed)-.5)*.17;
    const long=height*[.88,1,.71][stem]*grown;
    const px=t=>side*long*(.2*t+.35*t*t)+wind*long*.17*t*t;
    const py=t=>-long*(t-.12*Math.abs(side)*t*t-.045*Math.abs(wind)*t*t);
    ctx.strokeStyle='#526344';ctx.lineWidth=1.45*grown;ctx.beginPath();ctx.moveTo(0,.35);
    for(let i=1;i<=12;i++)ctx.lineTo(px(i/12),py(i/12));ctx.stroke();
    ctx.strokeStyle='#c5ba82';ctx.lineWidth=.48;ctx.beginPath();ctx.moveTo(-.35,-1);
    for(let i=1;i<=9;i++)ctx.lineTo(px(i/12)-.35,py(i/12));ctx.stroke();
    for(const t of [.33,.57]){
      const xx=px(t),yy=py(t);
      ctx.strokeStyle='#646a43';ctx.lineWidth=1.05;ctx.beginPath();
      ctx.moveTo(xx-1,yy+.3);ctx.lineTo(xx+1.0,yy-.25);ctx.stroke();
    }
    const bloom=smooth(start+.26,.99,maturity);
    if(bloom<.02)continue;
    const xx=px(1),yy=py(1),arc=(side+.49+wind*.26)*6.5;
    ctx.strokeStyle='#968355';ctx.lineWidth=.85*bloom;
    ctx.beginPath();ctx.moveTo(xx,yy);ctx.quadraticCurveTo(xx+arc*.5,yy-3*bloom,xx+arc,yy+2*bloom);ctx.stroke();
    for(let n=0;n<8;n++){
      const q=(n+.45)/8, arm=n%2?-1:1;
      const ax=xx+arc*q,ay=yy+(-4*q+6*q*q)*bloom;
      const bx=ax+arm*(1.4+2.0*q)*bloom,by=ay+(1.7+2.6*q)*bloom;
      ctx.strokeStyle='#ac9b62';ctx.lineWidth=.55;ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineTo(bx+arm*1.15*bloom,by+1.7*bloom);ctx.stroke();
      ctx.fillStyle=arm>0?'#cab879':'#ab975c';
      ctx.beginPath();ctx.ellipse(bx,by,.68*bloom,1.45*bloom,arm*-.48,0,TAU);ctx.fill();
    }
  }
  // The tight basal sheaths meet the root collar exactly at the modeled soil.
  const collar=smooth(0,.36,maturity);
  ctx.fillStyle='#9a8256';ctx.beginPath();ctx.moveTo(-1.65*collar,.25);
  ctx.quadraticCurveTo(-1.8*collar,-2.3*collar,-1.1*collar,-5*collar);
  ctx.lineTo(.2*collar,-1.6*collar);ctx.lineTo(1.6*collar,-4.4*collar);
  ctx.lineTo(1.3*collar,.25);ctx.closePath();ctx.fill();
  ctx.restore();
}

function woodyPlant(ctx,x,y,size,seed,wind,maturity,species){
  const tall=species==='tree'||species==='sapling';
  const height=(tall?37:22)*size, spread=height*(tall?.46:.68);
  ctx.save();ctx.translate(x,y);ctx.scale(maturity,maturity);
  const lean=wind*height*.055 + (hash(11,63,seed)-.5)*height*.12;
  for(let j=0;j<11;j++){
    const a=(j-5)/5, h=height*(.61+.33*(1-Math.abs(a))+.11*hash(j,343,seed));
    const tx=a*spread+lean,ty=-h,bx=a*spread*.15,by=-h*(tall?.54:.25);
    ctx.lineWidth=size*(tall?1.2:.87);ctx.strokeStyle='#685f45';ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(bx,by,tx,ty);ctx.stroke();
    for(let k=0;k<10;k++){
      const dx=(hash(j*15+k,2,seed)-.5)*spread*.44, dy=(hash(j*15+k,4,seed)-.5)*h*.26;
      ctx.fillStyle=['#526848','#728255','#879260','#677949'][k%4];
      ctx.beginPath();ctx.ellipse(tx+dx,ty+dy,size*(1.4+hash(k,j,seed)),size*.9,a*.3+(k%2?-.5:.6),0,TAU);ctx.fill();
    }
  }
  ctx.restore();
}

function plantKey(plant){return plant.id??[plant.x,plant.y,plant.species].join('/');}

function fieldGrasses(ctx,world,box,ground,seed,clock,frame,p) {
  if(!world?.cells || !world.initialSurface)return;
  const width=ground.tops.length;
  // Only unobscured original topsoil and rooted surface parcels retain a tuft.
  for(let strip=0;strip<Math.ceil(width/9);strip++){
    const col=strip*9+Math.floor(hash(strip,61,seed)*7);
    if(col>=width)continue;
    const xx=(col+.46)*GRID, top=ground.tops[col], parcel=world.cells[top*width+col];
    if(xx<box.left-8||xx>box.right+8||!parcel||parcel.material>=4)continue;
    if(!(parcel.root || (parcel.deposit==='natural' && parcel.origin===top*width+col && top===world.initialSurface[col]))) continue;
    if(world.plants?.some(plant=>Math.abs(plant.x-col)<=1))continue;
    const lo=top*GRID+.5;
    const q=hash(strip,515,seed), length=6+q*4.5;
    const dry=frame?.type==='wind';
    const sway=.64*Math.sin(clock*1.2+strip*.79)+.31*Math.sin(clock*1.9+strip*2.7)+gustAt(frame,p,xx)*length*.45;
    ctx.lineWidth=dry?.92:.62;ctx.strokeStyle=q>.55?'#7f855b':'#64734e';
    ctx.beginPath();
    for(let i=-1;i<=1;i++){
      const fan=i*(1.25+q),h=length*(i===0?1:.76)/(1+Math.abs(sway)*.032),bend=fan+sway;
      ctx.moveTo(xx+fan*.23,lo);
      ctx.quadraticCurveTo(xx+fan*.45+sway*.1,lo-h*.64,xx+bend,lo-h);
    }
    ctx.stroke();
    if(dry) {
      const spread=Math.abs(gustAt(frame,p,xx));
      ctx.fillStyle='#7d8054';
      for(const j of [-2,0,2]) {
        const h=length*(.75+.18*hash(strip,j,seed)), x0=xx+j;
        const dx=sway*(.84+.23*hash(j,strip,seed))+j*.8;
        const tipY=lo-h/(1+spread*.22);
        ctx.beginPath();ctx.moveTo(x0-.32,lo);
        ctx.quadraticCurveTo(x0+dx*.25,tipY-.4,x0+dx,tipY);
        ctx.quadraticCurveTo(x0+dx*.29,tipY+2.2,x0+.42,lo);ctx.fill();
      }
    }
    if(q>.34){
      const tipX=xx+sway,tipY=lo-length/(1+Math.abs(sway)*.032);
      ctx.fillStyle=q>.72?'#b1a16c':'#a29a6b';
      for(let n=0;n<4;n++){
        const side=n%2?1:-1;
        ctx.beginPath();ctx.ellipse(tipX+side*.36,tipY+n*.49,.26,.71,side*-.59-sway*.1,0,TAU);ctx.fill();
      }
    }
  }
}

export function drawPlants(ctx,{world,previousWorld,frame,progress=1,time=0,view,ground,seed=0}) {
  if(!ground?.tops?.length)return;
  const plants=world?.plants??[],previous=previousWorld?.plants??[];
  const box=bounds(view),nowKeys=new Set(plants.map(plantKey)),oldKeys=new Set(previous.map(plantKey));
  const p=clamp(progress,0,1),growth=smooth(.025,.82,p);
  const clock=frame?p*4.5:time*.0007;
  ctx.save();fieldGrasses(ctx,world,box,ground,seed,clock,frame,p);ctx.restore();
  if(!plants.length&&!previous.length)return;
  const paint=(plant,maturity)=>{
    if(maturity<.018)return;
    const x=(plant.x+.5)*GRID, y=plant.y*GRID;
    if(!Number.isFinite(y)||x<box.left-65||x>box.right+65)return;
    const localSeed=seed ^ Math.imul(Math.floor(plant.x+1),19013) ^ Math.imul(Math.floor(plant.y+1),6007);
    const wind=Math.sin(clock+hash(1,5,localSeed)*TAU)*.44+Math.sin(clock*.43+plant.x*.08)*.26+gustAt(frame,p,x);
    const size=clamp(Number(plant.size)||1,.35,2.2);
    if(plant.species==='tree'||plant.species==='sapling'||plant.species==='shrub')
      woodyPlant(ctx,x,y,size,localSeed,wind,maturity,plant.species);
    else grass(ctx,x,y,size,localSeed,wind,maturity);
  };
  if(frame&&previousWorld&&p<1){
    for(const plant of previous)if(!nowKeys.has(plantKey(plant)))paint(plant,1-growth);
  }
  for(const plant of plants){
    const added=frame&&previousWorld&&!oldKeys.has(plantKey(plant));
    paint(plant,added?growth:1);
  }
}
