import {W,H,createWorld,surface,dig,snapshot,beginStroke,advanceStroke,finishStroke,applyStroke,aimStroke,probeBlade,locateCoffin,placeCoffin,evolve,inspect} from './model.js';
import {createRenderer} from './renderer.js';
import {facetLabels,sampleView} from './sample-view.js';

const id=name=>document.getElementById(name);
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const canvas=id('scene'), renderer=createRenderer(canvas), dialog=id('modal');
const referenceMarker=id('reference-marker'), comparisonMarker=make('span','B');
comparisonMarker.id='comparison-marker';comparisonMarker.hidden=true;
comparisonMarker.setAttribute('aria-hidden','true');referenceMarker.after(comparisonMarker);
const storageKey='strata.fieldbook.v1';
const guideKey='strata.themeGuide.seen';
const shovelHint='按住拖铲 · 停稳松手回填 · 甩动松手抛土';
const phaseSteps=document.querySelectorAll('.phases li');
const processNames={rain:'径流冲刷',overbank:'河水漫溢',wind:'风力搬运',grazing:'放牧',roots:'根系生长',
 burrow:'动物掘穴',slump:'坑壁滑落',stabilize:'坡面调整',collapse:'棺板塌陷',weathering:'木材风化'};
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
let sample=null,reference=null,sampleLocked=false,surveyPress=null,noticeTimer,livePointer=null;
let showGuide=true;
try{showGuide=!localStorage.getItem(guideKey)}catch{}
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
function dismissGuide(){
 if(!showGuide)return;
 showGuide=false;
 id('theme-guide').hidden=true;
 try{localStorage.setItem(guideKey,'1')}catch{}
}
function newWorld(s=freshSeed(),site){
 seed=s;world=createWorld(seed,site);phase='build';tool='shovel';eventSeed=null;actions=[];result=null;frame=0;playing=false;progress=0;hover=null;preview=null;particles=[];placedAt=-10000;gesture=null;
 sample=null;reference=null;sampleLocked=false;
}
function restore(){
 try{
  const state=JSON.parse(localStorage.getItem(storageKey));
  if(![1,2,3].includes(state?.v)||!Array.isArray(state.actions)||!Number.isInteger(state.seed))return false;
  newWorld(state.seed,state.initialSite);actions=state.actions;for(const a of actions)apply(world,a);
  if(state.v>=2 && ['replay','survey'].includes(state.phase) && Number.isInteger(state.eventSeed)){
   eventSeed=state.eventSeed;result=evolve(world,{eventSeed,boundary:'river'});phase=state.phase;tool='profile';
   frame=clamp(Number.isInteger(state.frame)?state.frame:0,0,result.frames.length-1);progress=1;

  }return true
 }catch{return false}
}
function notice(text){id('notice').textContent=text;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>id('notice').textContent='',2300)}
function stopGesture(){
 const pointer=livePointer;
 livePointer=null;gesture=null;aim=null;surveyPress=null;
 if(pointer!=null&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);
 dirty=true
}
function openDialog(title,render){
 stopGesture();if(playing)pause();id('modal-title').textContent=title;id('modal-body').replaceChildren();render(id('modal-body'));if(!dialog.open)dialog.showModal()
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
function select(t){
 stopGesture();tool=t;preview=null;hover=null;
 if(phase==='survey'){
  if(sample)sample=readingAt(sample);
  if(reference)reference=readingAt(reference);
 }
 sync()
}
function setControl(button,label,icon){
 button.setAttribute('aria-label',label);
 button.title=label;
 button.textContent=icon?'':label;
 if(icon)button.dataset.icon=icon;
 else delete button.dataset.icon;
}
function sync(){
 document.body.dataset.phase=phase;
 for(const step of phaseSteps){
  if(step.dataset.phase===phase)step.setAttribute('aria-current','step');
  else step.removeAttribute('aria-current');
 }
 id('where').textContent=world.inundable?'低位河阶':world.siteName;
 id('undo').hidden=phase!=='build'||!actions.length;
 const replay=phase==='replay';
 const advance=id('advance');
 if(phase==='build')setControl(advance,'确定');
 else if(phase==='survey')setControl(advance,'回溯','rewind');
 else setControl(advance,'返回调查');
 id('cinema').hidden=!replay;
 id('film-caption').hidden=!replay;
 id('tools').hidden=replay;
 id('readout').hidden=phase!=='survey';
 id('theme-guide').hidden=phase!=='build'||!showGuide||!!actions.length;
 id('instruction').textContent=phase==='build'?(tool==='shovel'?shovelHint:'点击坑底安放木棺'):phase==='survey'?'对照填土与自然土界线，用两种以上工具互证':'';
 const belt=id('tools');belt.replaceChildren();
 if(!replay){
  for(const [key,label] of catalog()){
   const b=make('button',null,'slot');b.title=label;b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(tool===key));b.disabled=key==='coffin'&&!!world.coffin;
   const img=make('img');img.className='item-art';img.alt='';img.src=assets[key];b.append(img,make('strong',label));b.onclick=()=>select(key);belt.append(b)
  }
 }else showFrame();
 if(phase==='survey')renderSurvey();
 positionMarkers();
 dirty=true
}
id('advance').onclick=()=>{
 stopGesture();preview=null;particles=[];hover=null;
 if(phase==='build'){
  dismissGuide();
  eventSeed=freshSeed();result=evolve(world,{eventSeed,boundary:'river'});phase='survey';tool='profile'
 }else if(phase==='survey'){
  phase='replay';frame=0;progress=0;playing=true;frameStart=performance.now()
 }else{
  playing=false;phase='survey';
 }
 sync();save()
};
function replayConclusion(){
 const activity=new Set(result.frames.filter(f=>f.type!=='rain'||f.transfers?.length).map(f=>processNames[f.type]).filter(Boolean));
 const dug=actions.some(a=>a.tool==='shovel'||a.tool==='trowel');
 let cut=activity.size>0?'未发生人为开挖，但自然营力可能局部改造原生层界。':'未发生人为开挖，原生水平层界基本保持连续。';
 if(dug){
  const initial=createWorld(seed,world.siteId);
  const crosses=initial.cells.some((cell,i)=>{
   const above=initial.cells[i-W];
   return cell&&above&&cell.material!==above.material&&
    (world.cells[i]?.origin!==i||world.cells[i-W]?.origin!==i-W);
  });
  cut=crosses?'开挖截断原生层界，坑壁界面晚于被切地层。':'开挖留下负向界面，可借层界交接判断先后。';
 }
 const processes=[...activity].join('、');
 const fabric=processes?'经'+processes+'，土团、孔隙与薄层记录了搬运与扰动。':'土团与孔隙的差异可区分回填与原位土。';
 const burial=result.frames.some(f=>f.phosphorus?.released>.2);
 const dung=result.final.phosphorus.dungInput>0;
 const sediment=result.final.phosphorus.sedimentInput>0;
 const inputs=[burial?'埋藏分解与矿物固定':'',dung?'地表放牧输入':'',sediment?'漫滩沉积携入的外源磷':''].filter(Boolean);
 const chemistry=inputs.length?inputs.join('、')+'改变磷分布，须对照同层背景。':'本局无新增外源或埋藏磷输入，磷差异主要反映原生本底与土体搬运。';
 return [['打破',cut],['组构',fabric],['磷迹',chemistry],['互证','合看界面、薄片与化学梯度，方能重建埋藏与改造史。']].map(([label,text])=>{
  const row=make('li');row.append(make('strong',label),make('span',text));return row;
 });
}
function showFrame(){
 const frames=result.frames,f=frames[frame],last=frame===frames.length-1;
 const count=id('film-count'),counter=(frame+1)+' / '+frames.length;
 if(count.textContent!==counter)id('film-description').parentElement.scrollTop=0;
 count.textContent=counter;
 id('film-period').textContent=f.period;
 id('film-title').textContent=f.title;
 id('film-description').textContent=f.description;
 const conclusion=id('film-conclusion');
 conclusion.hidden=f.type!=='survey';
 conclusion.replaceChildren(...(f.type==='survey'?replayConclusion():[]));
 const indicator=id('film-progress');
 indicator.max=frames.length;indicator.value=frame+1;
 id('prev-frame').disabled=frame===0;
 id('next-frame').disabled=last;
 const button=id('play-pause');
 if(playing)setControl(button,'暂停','pause');
 else if(last)setControl(button,'重播','replay');
 else setControl(button,'继续播放','play');
 dirty=true
}
function pause(){progress=clamp((performance.now()-frameStart)/duration(),0,1);playing=false;showFrame()}
function stepFrame(offset){
 frame=clamp(frame+offset,0,result.frames.length-1);
 progress=1;playing=false;showFrame();save();
}
id('prev-frame').onclick=()=>stepFrame(-1);
id('next-frame').onclick=()=>stepFrame(1);
id('play-pause').onclick=()=>{
 if(playing){pause();return}
 if(frame===result.frames.length-1){frame=0;progress=0}
 else if(progress===1){frame++;progress=0}
 frameStart=performance.now()-progress*duration();playing=true;showFrame();save()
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
 dismissGuide();id('undo').hidden=false;save();hoverAt(p)
}
function setCoffin(p){
 if(!placeCoffin(world,p.x,p.y,true)){notice('需要更平稳的坑底');return}
 actions.push({tool:'coffin',x:p.x,y:p.y,closeFit:true});dismissGuide();placedAt=performance.now();preview=null;tool='shovel';sync();save()
}
function samePoint(a,b){return !!a&&!!b&&a.x===b.x&&a.y===b.y}
function readingAt({x,y}){
 const final=result.final;
 const reading=inspect(final,x,y,tool);
 if(!reading.valid&&y<final.initialSurface[x]&&y<surface(final,x))return null;
 return {...reading,x,y,tool};
}
function positionMarkers(){
 const a=phase==='survey'?reference:null;
 const b=a&&sampleLocked?sample:null;
 renderer.setSurveySamples([a,b].filter(Boolean));
 const rect=canvas.getBoundingClientRect();
 for(const [marker,point] of [[referenceMarker,a],[comparisonMarker,b]]){
  if(!point){marker.hidden=true;continue}
  const {x,y}=renderer.project(point.x+.5,point.y+.5);
  marker.hidden=x<0||x>=rect.width||y<0||y>=rect.height;
  marker.style.left=x+'px';marker.style.top=y+'px';
 }
}
function facetList(keys){
 const list=make('ul',null,'facet-list');
 for(const key of keys)if(facetLabels[key])list.append(make('li',facetLabels[key],'facet'));
 return list;
}
function comparisonRow(point,reading,other){
 const row=make('div',null,'compare-row');
 const value=make('div',null,'compare-reading');
 const different=reading&&other&&reading.value!==other.value;
 value.append(make('span',reading?.value??'点击另一点锁定 B',different?'compare-value':undefined));
 if(reading&&tool!=='phosphorus'){
  const exclusive=reading.facets.filter(key=>!other?.facets.includes(key));
  if(exclusive.length)value.append(facetList(exclusive));
 }
 row.append(make('span',point,'compare-point'),value);
 return row;
}
function renderComparison(){
 const box=id('sample-comparison');
 box.hidden=!reference;box.replaceChildren();
 if(!reference)return;
 const other=samePoint(sample,reference)?null:sample;
 const rows=make('div',null,'compare-rows');
 rows.append(comparisonRow('A',reference,other),comparisonRow('B',other,reference));
 box.append(rows);
 if(!other)return;
 if(tool==='phosphorus'){
  const delta=other.score-reference.score;
  const text=Number.isFinite(delta)?'ΔP（B − A） '+(delta>0?'+':'')+delta:'ΔP（B − A） 暂无可比土样';
  box.append(make('p',text,'compare-summary compare-delta'));
  if(Number.isFinite(delta)&&other.material!==reference.material)
   box.append(make('p','两点土质不同，建议与同层自然土对照。','compare-summary'));
 }else if(reference.valid&&other.valid){
  const shared=reference.facets.every(key=>other.facets.includes(key))&&other.facets.every(key=>reference.facets.includes(key));
  const summary=shared?(reference.value===other.value?'两处特征一致。':'土类不同，特征一致。'):'仅列各自独有特征。';
  box.append(make('p',summary,'compare-summary'));
 }
}
function renderSurvey(){
 id('clear-reference').hidden=!reference;
 id('reference-hint').hidden=!!reference;
 renderComparison();
 const body=id('sample-content');body.parentElement.scrollTop=0;body.replaceChildren();
 if(!sample){
  body.append(make('p','移动指针或轻触剖面，查看该处的土样。','sample-placeholder'));
  return;
 }
 const title=make('h3',sample.title);title.id='sample-title';
 const heading=make('div',null,'sample-heading');
 heading.append(title,make('p',sample.value,'sample-value'));
 body.append(heading);
 if(sample.facets.length)body.append(facetList(sample.facets));
 body.append(make('p',sample.text));
 if(sample.valid)sampleView(body,result.final,sample,reference?.score);
 if(sample.detail){
  const detail=make('p',null,'sample-detail');
  detail.append(make('strong','田野提示'),document.createTextNode(sample.detail));
  body.append(detail);
 }
}
function sampleAt(p){
 if(!p||sampleLocked||samePoint(p,sample))return;
 const current=readingAt(p);
 if(!current)return;
 sample=current;renderSurvey();dirty=true;
}
function lockSample(p){
 if(!p||samePoint(p,reference))return;
 const current=samePoint(p,sample)?sample:readingAt(p);
 if(!current?.valid)return;
 sample=current;
 if(reference)sampleLocked=true;
 else reference=current;
 positionMarkers();renderSurvey();dirty=true;
}
id('clear-reference').onclick=()=>{
 reference=null;sample=null;sampleLocked=false;
 positionMarkers();renderSurvey();dirty=true;
};
id('dock-readout').onclick=()=>{
 const readout=id('readout'),button=id('dock-readout'),left=readout.dataset.dock!=='left';
 readout.dataset.dock=left?'left':'right';
 button.textContent=left?'移右':'移左';
 button.setAttribute('aria-label',left?'移至右侧':'移至左侧');
};
canvas.onpointerdown=e=>{
 if(livePointer!=null||e.button!==0||phase==='replay')return;
 const p=grid(e);
 if(!p)return;
 livePointer=e.pointerId;canvas.setPointerCapture(e.pointerId);hoverAt(p);
 if(phase==='build'&&tool==='shovel')startDrag(p);
 if(phase==='survey'){
  surveyPress={x:e.clientX,y:e.clientY};
  sampleAt(p);
 }
};
canvas.onpointermove=e=>{
 if(phase==='replay'||(livePointer!=null&&livePointer!==e.pointerId))return;
 const p=grid(e);
 hoverAt(p);
 if(phase==='survey'){
  if(surveyPress&&Math.hypot(e.clientX-surveyPress.x,e.clientY-surveyPress.y)>8)surveyPress=null;
  sampleAt(p);
 }
 if(p&&gesture)advanceDrag(p)
};
canvas.onpointerup=e=>{
 if(livePointer!==e.pointerId)return;
 const p=grid(e);
 livePointer=null;
 if(gesture){const [x,y]=gesture.path.at(-1);releaseDrag(p||{x,y})}
 else if(p&&phase==='build'&&tool==='coffin')setCoffin(p);
 else if(phase==='survey'){
  if(surveyPress&&Math.hypot(e.clientX-surveyPress.x,e.clientY-surveyPress.y)<=8)lockSample(p);
  else sampleAt(p);
  surveyPress=null;
 }
 if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
 if(e.pointerType==='touch')hoverAt(null)
};
canvas.onpointercancel=()=>{stopGesture();hoverAt(null)};
canvas.onlostpointercapture=()=>{if(livePointer!=null)stopGesture()};
canvas.onpointerleave=()=>{if(!gesture)hoverAt(null)};
window.addEventListener('blur',()=>{stopGesture();hoverAt(null)});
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
  renderer.draw(shown(),{time:now,tool,phase,hover,hoverProbe:phase==='build'&&hover?hoverProbe:null,aim:gesture?aim:null,stroke:gesture,particles,
   sample:sampleLocked||samePoint(sample,reference)?null:sample,coffinPreview:preview,placedAt,
   previousWorld:phase==='replay'&&frame?result.frames[frame-1].world:null,frame:phase==='replay'?result.frames[frame]:null,progress:phase==='replay'?progress:1,playing});
  dirty=false;lastPaint=now
 }requestAnimationFrame(tick)
}
if(!restore())newWorld();save();sync();new ResizeObserver(()=>{dirty=true;positionMarkers()}).observe(canvas);requestAnimationFrame(tick);
