import {W, H, grainClass, isLaminaCell} from './model.js';
import {materialColors} from './renderer.js';

const width = 320, height = 132;
export const facetLabels = {
  wood: '木质纹理', root: '根形孔道', channel: '动物洞道', organic: '有机细屑',
  clod: '块状组构', crumb: '团粒孔隙', settled: '微层排列',
  lamina: '薄层沉积', mix: '异色土团', contact: '接触面', background: '基质均一', phosphorus: '相对磷'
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

function trace(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
}

function paintFabric(ctx, fabric, base, left, top, side, rand) {
  ctx.save(); ctx.translate(left, top);
  if (fabric==='clod') {
    const turn=Math.floor(rand()*4)*Math.PI/2;
    ctx.translate(side/2,side/2);ctx.rotate(turn);ctx.translate(-side/2,-side/2);
    const rows=[0,.28,.64,1];
    const center=.34+rand()*.25;
    const seam=rows.map(y=>[side*(center+(rand()-.5)*.26+(y-.5)*.22),side*y]);
    const seams=[seam], clods=[[[0,0],...seam,[0,side]]];
    if (rand()<.58) {
      const split=1+Math.floor(rand()*2),pivot=seam[split];
      const branch=[pivot,[side*.78,pivot[1]+side*(rand()-.5)*.23],[side,side*(.33+rand()*.34)]];
      seams.push(branch);
      clods.push([...seam.slice(0,split),...branch,[side,0]],
        [...branch,[side,side],...seam.slice(split+1).reverse()]);
    } else clods.push([...seam,[side,side],[side,0]]);
    for (const [i,clod] of clods.entries()) {
      trace(ctx,clod);ctx.closePath();
      ctx.fillStyle=i%2?'rgba(20, 18, 14, 0.13)':'rgba(248, 228, 184, 0.10)';ctx.fill();
    }
    for (const seam of seams) {
      trace(ctx,seam.map(([x,y])=>[x+1,y]));ctx.strokeStyle='rgba(248, 228, 184, 0.22)';ctx.lineWidth=.8;ctx.stroke();
      trace(ctx,seam);ctx.strokeStyle='rgba(20, 18, 14, 0.62)';ctx.lineWidth=.9;ctx.stroke();
    }
  } else if (fabric==='crumb') {
    ctx.fillStyle='rgba(22, 20, 16, 0.55)';ctx.fillRect(0,0,side,side);
    const positions=[[.22,.18],[.64,.17],[.43,.46],[.83,.48],[.18,.76],[.57,.81],[.87,.83]];
    for (const [u,v] of positions.slice(0,5+Math.floor(rand()*3))) {
      const x=side*(u+(rand()-.5)*.08),y=side*(v+(rand()-.5)*.09),r=side*(.12+rand()*.049);
      ellipse(ctx,x,y,r,r*(.72+rand()*.24),rand()*2,base);
      ellipse(ctx,x-r*.18,y-r*.23,r*.68,r*.48,-.34,'rgba(248, 228, 184, 0.19)');
      ellipse(ctx,x+r*.3,y+r*.1,r*.14,r*.18,.1,'rgba(20, 18, 14, 0.45)');
    }
  } else {
    const bands=3+Math.floor(rand()*2), phase=rand()*Math.PI*2;
    for (let i=0;i<bands;i++) {
      const h=side*(.16+.69*i/(bands-1));
      const at=x=>h+Math.sin(x/side*5.1+phase+i*.23)*side*.035;
      for (const [dy,color,stroke] of [[0,'rgba(25, 21, 15, 0.34)',1.25],[-.75,'rgba(244, 219, 171, 0.27)',.65]]) {
        trace(ctx,Array.from({length:9},(_,j)=>{const x=j*side/8;return [x,at(x)+dy]}));
        ctx.strokeStyle=color;ctx.lineWidth=stroke;ctx.stroke();
      }
      for (let j=0;j<8;j++) {
        const x=rand()*side;
        ellipse(ctx,x,at(x)+(rand()-.5)*1.8,.68,.36,0,'rgba(250, 231, 181, 0.40)');
      }
    }
  }
  ctx.restore();
}

// The matrix hue and texture follow site and material. Channels, organic
// fragments and laminae appear only where the sampled cells carry those features.
function paintCell(ctx, world, cell, gx, gy, left, top, side, micro, palette) {
  const thin=isLaminaCell(world,gx,gy);
  const base=cell?.source==='river'&&!thin?(grainClass(world,cell)===2?'#a3815a':'#b0956d'):
    (palette[cell?.material]||'#72543a');
  ctx.fillStyle = cell ? base : '#d3d4bf';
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
    const fabric=micro?cell.fabric:null;
    const count=fabric==='crumb'?0:(micro ? 27 : 15)+[20,9,0][grain];
    for (let i = 0; i < count; i++) {
      const r=[.52,1.10,1.95][grain]*(.47+rand()*(thin?.45:1));
      const fill=rand()>.45?'rgba(250,231,181,.45)':'rgba(47,36,26,.33)';
      const y=top+rand()*side;
      ellipse(ctx,left+rand()*side,y,r*(thin?1.46:1.22),r,thin?(rand()-.5)*.36:rand()*3,fill);
    }
    if (fabric==='clod'||fabric==='crumb'||fabric==='settled') paintFabric(ctx,fabric,base,left,top,side,rand);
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
  const palette=materialColors(world);
  for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) {
    const gx = x0+i, gy = y0+j;
    paintCell(ctx, world, cellAt(world,gx,gy), gx, gy, left+i*side, top+j*side, side, micro, palette);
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
  const side=16, cols=19, rows=7, left=8, top=10;
  drawField(ctx,world,x,y,cols,rows,left,top,side,false);
  const bx=left+6*side, by=top+2*side;
  ctx.strokeStyle=theme.ground;ctx.lineWidth=3;ctx.strokeRect(bx,by,7*side,3*side);
  ctx.strokeStyle=theme.gold;ctx.lineWidth=1.4;ctx.strokeRect(bx,by,7*side,3*side);
  ctx.fillStyle=theme.panel;ctx.fillRect(12,15,40,20);
  orientation(ctx,theme,21,25);
  const cx=left+9.5*side, cy=top+3.5*side;
  line(ctx,cx-3,cy,cx+3,cy,theme.gold);line(ctx,cx,cy-3,cx,cy+3,theme.gold);
}

function thinSection(ctx, world, sample, theme, x, y) {
  const side = 23, left = 10, top = 8.5;
  drawField(ctx,world,x,y,5,5,left,top,side,true);
  ctx.strokeStyle=theme.line;ctx.lineWidth=1;ctx.strokeRect(left-.5,top-.5,side*5+1,side*5+1);
  orientation(ctx,theme,153,19);
  word(ctx,theme,'定向薄片',153,48,18);
  const items=Object.keys(facetLabels).filter(key=>sample.facets.includes(key));
  items.slice(0,2).forEach((key,i)=>{
    line(ctx,153,81+18*i,162,81+18*i,theme.gold,2);
    word(ctx,theme,facetLabels[key],168,85+18*i,13,theme.muted);
  });
}

function phosphorus(ctx, sample, theme, referenceScore) {
  const score = sample.score;
  const reference = Number.isFinite(referenceScore)&&referenceScore>0?referenceScore:0;
  const maximum = Math.max(100,Math.ceil(Math.max(score,reference)/25)*25);
  word(ctx,theme,'磷相对指数',16,24,14);
  word(ctx,theme,String(score),16,61,38,theme.gold);
  const labelX = 26 + ctx.measureText(String(score)).width;
  word(ctx,theme,'无量纲',labelX,59,13,theme.muted);
  const left=18,right=302,trackY=85;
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
    section:'偏光定向薄片 · 微结构示意',
    phosphorus:'相对磷指数 · 同高度至多 3 格 · 无量纲',
    profile:'剖面放大 · 金框为 7×3 格观察窗'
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
