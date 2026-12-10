import {W, H, grainClass, isLaminaCell} from './model.js';

const width = 320, height = 148;
export const facetLabels = {
  wood: '木质纹理', root: '根形孔道', channel: '动物洞道', organic: '有机细屑',
  lamina: '薄层沉积', mix: '异色土团', contact: '接触面', background: '基质均一', phosphorus: '相对磷'
};
const colors = {
  guangzhou: ['#554531', '#a36c49', '#c89860', '#906448'],
  shimian: ['#554a35', '#a57050', '#bca37e', '#908974'],
  terrace: ['#584c38', '#a47750', '#c7a16f', '#957757']
};

function cellAt(world, x, y) {
  return x < 0 || y < 0 || x >= W || y >= H ? null : world.cells[y * W + x];
}

function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function line(ctx, x0, y0, x1, y1, color, thickness = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
}

function ellipse(ctx, x, y, rx, ry, rotation, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
  ctx.fill();
}

function word(ctx, theme, text, x, y, size = 12, color = theme.text) {
  ctx.font = size + 'px ' + theme.font;
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

function orientation(ctx, theme, x, y) {
  const color = theme.text;
  line(ctx, x, y + 5, x, y - 6, color, 1.6);
  line(ctx, x, y - 6, x - 3, y - 2, color, 1.6);
  line(ctx, x, y - 6, x + 3, y - 2, color, 1.6);
  word(ctx, theme, '上', x + 6, y + 4, 11);
}

// The matrix hue and texture follow site and material. Channels, organic
// fragments and laminae appear only where the sampled cells carry those features.
function paintCell(ctx, world, cell, gx, gy, left, top, side, micro) {
  const thin=isLaminaCell(world,gx,gy);
  const base=cell?.source==='river'?(grainClass(world,cell)===2?'#a3815a':'#b0956d'):
    (colors[world.siteId] || colors.terrace)[cell?.material];
  ctx.fillStyle = cell ? (base || '#72543a') : '#d3d4bf';
  ctx.fillRect(left, top, side + .2, side + .2);
  if (!cell) return;
  const rand = generator((cell.origin ?? 0) ^ world.seed ^ Math.imul(1319, gx + gy * W));
  ctx.save(); ctx.beginPath(); ctx.rect(left, top, side, side); ctx.clip();
  if (cell.material === 4) {
    for (let i = 0; i < 5; i++) {
      const yy = top + side * (i + rand() / 2) / 5;
      line(ctx, left - 1, yy, left + side + 1, yy + rand() * 2 - 1, '#cda46a', .8);
    }
  } else {
    const grain=grainClass(world,cell);
    const count=(micro ? 27 : 15)+[20,9,0][grain];
    for (let i = 0; i < count; i++) {
      const r=[.52,1.10,1.95][grain]*(.47+rand()*(thin?.45:1));
      const fill=rand()>.45?'rgba(250,231,181,.45)':'rgba(47,36,26,.33)';
      const y=top+rand()*side;
      ellipse(ctx,left+rand()*side,y,r*(thin?1.46:1.22),r,thin?(rand()-.5)*.36:rand()*3,fill);
    }
    const organic=cell.organic || (cell.dungResidue || 0)+(cell.freshDung || 0)*.32;
    if (organic>.04) for (let i = 0; i < Math.min(12,5+organic*8); i++) {
      const r = side * (.035 + rand()*.06);
      ellipse(ctx, left + rand()*side, top + rand()*side, r*1.5, r*.6, rand()*2, '#443b29');
    }
  }
  ctx.restore();
}

function drawField(ctx, world, x, y, cols, rows, left, top, side, micro) {
  const x0 = x - Math.floor(cols/2), y0 = y - Math.floor(rows/2);
  for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) {
    const gx = x0+i, gy = y0+j;
    paintCell(ctx, world, cellAt(world,gx,gy), gx, gy, left+i*side, top+j*side, side, micro);
  }
  ctx.save();ctx.beginPath();ctx.rect(left,top,cols*side,rows*side);ctx.clip();
  for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) {
    const gx=x0+i, gy=y0+j, c=cellAt(world,gx,gy);
    if (!c?.root && !c?.burrow) continue;
    const cx=left+(i+.5)*side, cy=top+(j+.5)*side;
    for (const key of ['burrow','root']) {
      if (!c[key]) continue;
      const color=key==='root'?'#d9bc82':'#524534';
      const radius=side*(key==='root'?.046:.091);
      ellipse(ctx,cx,cy,radius,radius*1.25,.15,color);
      for (const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]) {
        if (cellAt(world,gx+dx,gy+dy)?.[key])
          line(ctx,cx,cy,cx+dx*side,cy+dy*side,color,radius*1.55);
      }
    }
  }
  ctx.restore();
}

function profile(ctx, world, theme, x, y) {
  // The middle 7 × 3 cells are the exact observation window in inspect().
  const side=16, cols=19, rows=8, left=8, top=10;
  drawField(ctx,world,x,y,cols,rows,left,top,side,false);
  const bx=left+6*side, by=top+3*side;
  ctx.strokeStyle=theme.ground;ctx.lineWidth=3;ctx.strokeRect(bx,by,7*side,3*side);
  ctx.strokeStyle=theme.gold;ctx.lineWidth=1.4;ctx.strokeRect(bx,by,7*side,3*side);
  ctx.fillStyle=theme.panel;ctx.fillRect(12,15,40,20);
  orientation(ctx,theme,21,25);
  const cx=left+9.5*side, cy=top+4.5*side;
  line(ctx,cx-3,cy,cx+3,cy,theme.gold);line(ctx,cx,cy-3,cx,cy+3,theme.gold);
}

function thinSection(ctx, world, sample, theme, x, y) {
  const side = 25, left = 10, top = 11;
  drawField(ctx,world,x,y,5,5,left,top,side,true);
  ctx.strokeStyle=theme.line;ctx.lineWidth=1;ctx.strokeRect(left-.5,top-.5,side*5+1,side*5+1);
  orientation(ctx,theme,153,23);
  word(ctx,theme,'定向薄片',153,53,18);
  const items=Object.keys(facetLabels).filter(key=>sample.facets.includes(key));
  items.slice(0,2).forEach((key,i)=>{
    line(ctx,153,93+19*i,162,93+19*i,theme.gold,2);
    word(ctx,theme,facetLabels[key],168,97+19*i,13,theme.muted);
  });
}

function phosphorus(ctx, sample, theme, referenceScore) {
  const score = sample.score;
  const reference = Number.isFinite(referenceScore)&&referenceScore>0?referenceScore:0;
  const maximum = Math.max(100,Math.ceil(Math.max(score,reference)/25)*25);
  word(ctx,theme,'磷相对指数',16,28,14);
  word(ctx,theme,String(score),16,69,38,theme.gold);
  const labelX = 26 + ctx.measureText(String(score)).width;
  word(ctx,theme,'无量纲',labelX,67,13,theme.muted);
  const left=18,right=302,trackY=95;
  ctx.fillStyle=theme.line;ctx.fillRect(left,trackY,right-left,5);
  const px=left+(right-left)*score/maximum;
  ctx.fillStyle=theme.gold;ctx.fillRect(left,trackY,px-left,5);
  for (let i=0;i<=4;i++) {
    const x=left+(right-left)*i/4;
    line(ctx,x,trackY+6,x,trackY+11,theme.muted);
    ctx.textAlign=i===0?'left':i===4?'right':'center';
    word(ctx,theme,String(Math.round(maximum*i/4)),x,trackY+26,12,theme.muted);
  }
  ctx.textAlign='left';
  ctx.beginPath();ctx.moveTo(px-4.5,trackY-8);ctx.lineTo(px+4.5,trackY-8);ctx.lineTo(px,trackY-.5);ctx.closePath();ctx.fillStyle=theme.gold;ctx.fill();
  if(reference){
    const x=left+(right-left)*reference/maximum;
    line(ctx,x,trackY-9,x,trackY+8,theme.ground,3);
    line(ctx,x,trackY-9,x,trackY+8,theme.text);
    ctx.textAlign='center';
    word(ctx,theme,'A',x,trackY-12,11);
    ctx.textAlign='left';
  }
}

let palette;
function readPalette() {
  const style = getComputedStyle(document.documentElement);
  const token = name => style.getPropertyValue('--'+name).trim();
  return { text:token('text'), muted:token('muted'), gold:token('gold'), ground:token('sample-ground'),
    panel:token('panel'), line:token('line'), font:token('sans') };
}

/** Appends a read-only figure to the existing inspection area. */
export function sampleView(container, world, sample, referenceScore = 0) {
  if (!world || !sample) return;
  const x=Math.floor(sample.x),y=Math.floor(sample.y);
  const figure=document.createElement('figure');
  figure.className='sample-figure';
  const canvas=document.createElement('canvas');
  const scale=2;
  canvas.width=width*scale;canvas.height=height*scale;
  const cap=document.createElement('figcaption');
  const texts={
    section:'定向取样 · 结构示意',
    phosphorus:'相对磷指数 · 同一层位最多 3 格 · 无量纲',
    profile:'剖面放大 · 金框为 7 × 3 格观察窗口'
  };
  cap.textContent=texts[sample.tool]||texts.profile;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',cap.textContent+'。'+(sample.text||sample.value||''));
  figure.append(canvas,cap);container.append(figure);
  const ctx=canvas.getContext('2d');
  if(!ctx) return figure;
  const theme = palette ||= readPalette();
  ctx.scale(scale,scale);ctx.fillStyle=theme.ground;ctx.fillRect(0,0,width,height);
  if(sample.tool==='phosphorus') phosphorus(ctx,sample,theme,referenceScore);
  else if(sample.tool==='section') thinSection(ctx,world,sample,theme,x,y);
  else profile(ctx,world,theme,x,y);
  return figure;
}
