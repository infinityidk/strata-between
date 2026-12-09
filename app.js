import {W,H,createWorld,surface,dig,snapshot,beginStroke,advanceStroke,finishStroke,applyStroke,aimStroke,probeBlade,locateCoffin,placeCoffin,evolve,inspect} from './model.js';
import {createRenderer} from './renderer.js';
import {sampleView} from './sample-view.js';

const id=name=>document.getElementById(name);
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const canvas=id('scene'), renderer=createRenderer(canvas), dialog=id('modal');
const storageKey='strata.fieldbook.v1';
const shovelHint='按住拖铲 · 停稳松手回填 · 甩动松手抛土';
const buildTools=[
 ['shovel','土铲'],
 ['coffin','木棺']
];
const surveyTools=[
 ['profile','手持放大镜'],
 ['section','偏光显微镜'],
 ['phosphorus','土壤磷测定']
];
const assets={
 shovel:'./assets/shovel.webp',coffin:'./assets/coffin.webp',
 profile:'./assets/profile.webp',section:'./assets/section.webp',phosphorus:'./assets/phosphorus.webp'
};
let world,seed,eventSeed=null,actions=[],phase='build',tool='shovel',result=null;
let gesture=null,hover=null,hoverProbe=null,aim=null,preview=null,particles=[],placedAt=-10000;
let frame=0,playing=false,progress=0,frameStart=0,lastPaint=0,dirty=true;
let sample=null,noticeTimer,livePointer=null,lastCursor=null;
const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
const freshSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0]||1;
const catalog=()=>phase==='build'?buildTools:surveyTools;
const shown=()=>phase==='build'?world:phase==='survey'?result.final:result.frames[frame].world;
function duration(){
 const event=result.frames[frame],type=event.type;
 if(type==='wind')return 6300;
 if(type==='overbank')return 7100;
 if(type==='rain'&&!event.climate)return 7200;
 return type==='seal'||type==='survey'?1400:type==='rain'||type==='grazing'?5400:4000;
}
function apply(w,a){
 if(a.tool==='coffin')return placeCoffin(w,a.x,a.y,a.closeFit===true);
 if(a.path)return applyStroke(w,a.path,a.tool,a.impulse,a.strokeVersion??1);
 return dig(w,a.x,a.y,a.tx,a.ty,a.tool,a.impulse);
}
function save(){
 try{localStorage.setItem(storageKey,JSON.stringify({v:3,seed,initialSite:world.siteId,phase,eventSeed,actions,frame}))}catch{}
}
function hideSample(){id('readout').hidden=true;sample=null;dirty=true}
function newWorld(s=freshSeed(),site){
 seed=s;world=createWorld(seed,site);phase='build';tool='shovel';eventSeed=null;actions=[];result=null;frame=0;playing=false;progress=0;hover=null;preview=null;particles=[];placedAt=-10000;gesture=null;lastCursor=null;
 hideSample()
}
function restore(){
 try{
  const state=JSON.parse(localStorage.getItem(storageKey));
  if(![1,2,3].includes(state?.v)||!Array.isArray(state.actions)||!Number.isInteger(state.seed))return false;
  newWorld(state.seed,state.initialSite);actions=state.actions;for(const a of actions)apply(world,a);
  if(state.v>=2 && ['replay','survey'].includes(state.phase) && Number.isInteger(state.eventSeed)){
   eventSeed=state.eventSeed;result=evolve(world,{eventSeed,boundary:'river'});phase=state.phase;tool='profile';
   frame=clamp(state.frame||0,0,result.frames.length-1);progress=1;

  }return true
 }catch{return false}
}
function notice(text){id('notice').textContent=text;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>id('notice').textContent='',2300)}
function stopGesture(){
 const pointer=livePointer;
 livePointer=null;gesture=null;aim=null;
 if(pointer!=null&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);
 dirty=true
}
function openDialog(title,render){
 stopGesture();hideSample();if(playing)pause();id('modal-title').textContent=title;id('modal-body').replaceChildren();render(id('modal-body'));if(!dialog.open)dialog.showModal()
}
id('close-modal').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()});
function dialogButton(label,run){const b=make('button',label,'dialog-btn');b.onclick=run;return b}
function restart(){
 stopGesture();const old=world.siteId;let s=freshSeed();for(let i=0;i<10&&createWorld(s).siteId===old;i++)s=freshSeed();
 newWorld(s);sync();save()
}
id('reset').onclick=()=>{if(!actions.length&&phase==='build'){restart();return}
 openDialog('重开现场',body=>body.append(make('p','换一片随机土层，重新开始。'),dialogButton('重开',()=>{dialog.close();restart()}),dialogButton('继续本局',()=>dialog.close())))
};
id('undo').onclick=()=>{if(phase!=='build'||!actions.length)return;stopGesture();actions.pop();const w=createWorld(seed,world.siteId);actions.forEach(a=>apply(w,a));world=w;hover=null;particles=[];preview=null;sync();save()};
function select(t){stopGesture();tool=t;preview=null;hover=null;hideSample();sync()}
function setControl(button,label,icon){
 button.setAttribute('aria-label',label);
 button.title=label;
 button.textContent=icon?'':label;
 if(icon)button.dataset.icon=icon;
 else delete button.dataset.icon;
}
function sync(){
 document.body.dataset.phase=phase;
 id('where').textContent=world.inundable?'低位河阶':world.siteName;
 id('undo').hidden=phase!=='build'||!actions.length;
 id('reset').hidden=phase==='replay';
 const replay=phase==='replay';
 const advance=id('advance');
 if(phase==='build')setControl(advance,'确定');
 else if(phase==='survey')setControl(advance,'回溯','rewind');
 else setControl(advance,'重开','restart');
 id('cinema').hidden=!replay;
 id('tools').hidden=replay;
 id('instruction').textContent=phase==='build'&&tool==='shovel'?shovelHint:phase==='build'?'在坑中安放':'';
 const belt=id('tools');belt.replaceChildren();
 if(!replay){
  for(const [key,label] of catalog()){
   const b=make('button',null,'slot');b.title=label;b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(tool===key));b.disabled=key==='coffin'&&!!world.coffin;
   const img=make('img');img.className='item-art';img.alt='';img.src=assets[key];b.append(img,make('strong',label));b.onclick=()=>select(key);belt.append(b)
  }
 }else showFrame();
 dirty=true
}
id('advance').onclick=()=>{
 stopGesture();preview=null;particles=[];hover=null;lastCursor=null;hideSample();
 if(phase==='build'){
  eventSeed=freshSeed();result=evolve(world,{eventSeed,boundary:'river'});phase='survey';tool='profile'
 }else if(phase==='survey'){
  phase='replay';frame=0;progress=0;playing=true;frameStart=performance.now()
 }else{restart();return}
 sync();save()
};
function showFrame(){
 const f=result.frames[frame];id('film-description').textContent=f.title+'。'+f.description;
 const button=id('play-pause');
 if(playing)setControl(button,'暂停','pause');
 else if(frame===result.frames.length-1)setControl(button,'重播','replay');
 else setControl(button,'继续播放','play');
 dirty=true
}
function pause(){progress=clamp((performance.now()-frameStart)/duration(),0,1);playing=false;showFrame()}
id('play-pause').onclick=()=>{
 if(playing){pause();return}
 if(frame===result.frames.length-1){frame=0;progress=0}
 if(progress===1)progress=0;frameStart=performance.now()-progress*duration();playing=true;showFrame()
};
function grid(e){
 const p=renderer.point(e);
 if(!p)return null;
 if(phase==='build'&&tool==='shovel')return p;
 if(p.y<0)return null;
 return {x:Math.floor(p.x),y:Math.floor(p.y)}
}
function hoverAt(p){
 hover=p;hoverProbe=null;dirty=true;
 canvas.classList.toggle('has-tip',phase==='build'&&!!p&&tool==='shovel');
 if(phase==='build'&&p){
  if(tool==='coffin')preview=locateCoffin(world,p.x,p.y,true);
  else if(!gesture)hoverProbe=probeBlade(world,p.x,p.y,true)
 }else preview=null
}
function startDrag(p){
 const draft=snapshot(world);
 const live=beginStroke(draft,p.x,p.y,'shovel',3);
 gesture={draft,live,path:[[p.x,p.y]],trail:[{...p,time:performance.now()}]};
 aim=null;dirty=true
}
function strokeImpulse(now){
 const {trail}=gesture,last=trail.at(-1);
 if(now-last.time>100)return 0;
 const prior=trail[0];
 const speed=Math.hypot(last.x-prior.x,last.y-prior.y)/Math.max(25,now-prior.time);
 return clamp((speed-.055)*3.8,0,1)
}
function advanceDrag(p){
 const g=gesture,last=g.path.at(-1);
 if(Math.hypot(last[0]-p.x,last[1]-p.y)<.22)return;
 const now=performance.now();
 g.path.push([p.x,p.y]);advanceStroke(g.draft,g.live,p.x,p.y);
 g.trail.push({...p,time:now});
 while(g.trail.length>2&&now-g.trail[0].time>100)g.trail.shift();
 dirty=true
}
function releaseDrag(p){
 advanceDrag(p);
 const g=gesture;
 const [x,y]=g.path.at(-1);
 const impulse=strokeImpulse(performance.now());
 const moved=finishStroke(g.draft,g.live,x,y,impulse);
 gesture=null;aim=null;dirty=true;
 if(!moved.moved){hoverAt(p);return}
 world=g.draft;
 const time=performance.now();
 particles.push(...moved.particles.map(v=>({...v,launchX:moved.launch.x,launchY:moved.launch.y,pour:moved.pour,started:time})));
 particles.push(...moved.settled.map(v=>({...v,falling:true,started:time})));
 actions.push({tool:'shovel',path:g.path,impulse,strokeVersion:3});
 id('undo').hidden=false;save();hoverAt(p)
}
function setCoffin(p){
 if(!placeCoffin(world,p.x,p.y,true)){notice('需要更平稳的坑底');return}
 actions.push({tool:'coffin',x:p.x,y:p.y,closeFit:true});placedAt=performance.now();preview=null;tool='shovel';sync();save()
}
function positionReading(cursor){
 const box=id('readout'),stage=(cursor.target||canvas).getBoundingClientRect(),pad=5,gap=15;
 const left=Math.max(0,stage.left)+pad,right=Math.min(innerWidth,stage.right)-pad;
 const top=Math.max(0,stage.top)+pad;
 const bottom=Math.min(innerHeight,stage.bottom,id('controls').getBoundingClientRect().top)-pad;
 box.classList.toggle('short-reading',bottom-top<205);
 const {width,height}=box.getBoundingClientRect();
 const place=(x,y)=>({x:clamp(x,left,Math.max(left,right-width)),y:clamp(y,top,Math.max(top,bottom-height))});
 const choices=[place(cursor.x+gap,cursor.y-12),place(cursor.x-gap-width,cursor.y-12),
  place(cursor.x-width/2,cursor.y-gap-height),place(cursor.x-width/2,cursor.y+gap)];
 const clear=choices.find(({x,y})=>cursor.x+6<x || cursor.x-6>x+width || cursor.y+6<y || cursor.y-6>y+height);
 const {x,y}=clear||choices[0];
 box.style.left=x+'px';box.style.top=y+'px'
}
function sampleAt(p,cursor){
 if(!p){hideSample();return}
 lastCursor=cursor;
 if(!sample||sample.x!==p.x||sample.y!==p.y||sample.tool!==tool){
  const reading=inspect(result.final,p.x,p.y,tool);
  if(!reading.valid && p.y<result.final.initialSurface[p.x] && p.y<surface(result.final,p.x)){hideSample();return}
  sample={...reading,...p,tool};
  const body=id('sample-content');body.replaceChildren();id('readout').hidden=false;
  id('sample-title').textContent=reading.title;
  body.append(make('p',reading.valid&&tool!=='phosphorus'?reading.value+' · '+reading.text:reading.text));
  if(reading.valid)sampleView(body,result.final,sample);
  dirty=true
 }
 positionReading(cursor)
}
canvas.onpointerdown=e=>{
 if(livePointer!=null||e.button!==0||phase==='replay')return;
 const p=grid(e);
 if(!p)return;
 livePointer=e.pointerId;canvas.setPointerCapture(e.pointerId);hoverAt(p);
 if(phase==='build'&&tool==='shovel')startDrag(p);
 if(phase==='survey')sampleAt(p,{x:e.clientX,y:e.clientY,target:canvas})
};
canvas.onpointermove=e=>{
 if(phase==='replay'||(livePointer!=null&&livePointer!==e.pointerId))return;
 const p=grid(e);
 hoverAt(p);
 if(phase==='survey')sampleAt(p,{x:e.clientX,y:e.clientY,target:canvas});
 if(p&&gesture)advanceDrag(p)
};
canvas.onpointerup=e=>{
 if(livePointer!==e.pointerId)return;
 const p=grid(e);
 livePointer=null;
 if(gesture){const [x,y]=gesture.path.at(-1);releaseDrag(p||{x,y})}
 else if(p&&phase==='build'&&tool==='coffin')setCoffin(p);
 if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
 if(e.pointerType==='touch')hoverAt(null)
};
canvas.onpointercancel=()=>{stopGesture();hoverAt(null);hideSample()};
canvas.onlostpointercapture=()=>{if(livePointer!=null)stopGesture()};
canvas.onpointerleave=e=>{if(!gesture)hoverAt(null);if(phase==='survey'&&e.pointerType!=='touch')hideSample()};
window.addEventListener('blur',()=>{stopGesture();hoverAt(null);hideSample()});
function tick(now){
 if(phase==='replay'&&playing){
  progress=clamp((now-frameStart)/duration(),0,1);
  if(progress>=1){
   if(frame<result.frames.length-1){frame++;progress=0;frameStart=now}else playing=false;
   showFrame();save()
  }
 }
 particles=particles.filter(p=>now-p.started<600);
 if(gesture?.live.load.length){aim=aimStroke(gesture.draft,gesture.live,strokeImpulse(now));dirty=true}
 if(dirty||playing||particles.length||now-placedAt<650||now-lastPaint>(motionPreference.matches?500:90)){
  renderer.draw(shown(),{time:now,tool,phase,hover,hoverProbe:phase==='build'&&hover?hoverProbe:null,aim:gesture?aim:null,stroke:gesture,particles,sample,coffinPreview:preview,placedAt,
   previousWorld:phase==='replay'&&frame?result.frames[frame-1].world:null,frame:phase==='replay'?result.frames[frame]:null,progress:phase==='replay'?progress:1,playing});
  dirty=false;lastPaint=now
 }requestAnimationFrame(tick)
}
if(!restore())newWorld();save();sync();new ResizeObserver(()=>{dirty=true;if(sample&&lastCursor)positionReading(lastCursor)}).observe(canvas);requestAnimationFrame(tick);
