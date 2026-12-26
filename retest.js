const Retest=(()=>{
 const dialog=document.createElement('dialog');
 dialog.id='rtDialog';
 dialog.setAttribute('aria-label','三题回测');
 document.body.append(dialog);
 const rows=()=>Object.values(store.retests||{}).filter(r=>!r.removed);
 const pending=s=>rows().filter(r=>r.subject===s&&r.gain==null);
 const name=s=>store.subjects.find(x=>x.id===s)?.name||s;
 const ref=id=>store.mistakes.find(m=>m.id===id);
 const done=()=>rows().filter(r=>r.gain!=null);
 const sum=(list,key)=>Math.round(list.reduce((a,r)=>a+r[key],0)*100)/100;
 const stats=list=>{
  const got=sum(list,'gain'),lost=sum(list,'loss');
  return lost?'拿回 '+got+' / '+lost+' 分 · '+Math.round(100*got/lost)+'%':'暂无回测成绩';
 };
 function subject(t,date){
  if(t.subject==='单科检测')return Math.abs(Math.round(daysBetween('2026-12-27',date)/7))%2?'chemistry':'physics';
  return store.subjects.find(x=>x.name===t.subject)?.id;
 }
 function scheduled(s,date){
  const wd=new Date(date+'T00:00:00').getDay();
  return (store.dailyTaskTemplates.byWeekday?.[wd]||[]).some(t=>subject(t,date)===s);
 }
 function next(s){
  for(let n=1;n<=14;n++){
   const date=addDays(todayStr(),n);
   if(scheduled(s,date))return date;
  }
  return '';
 }
 const due=s=>pending(s).filter(r=>r.date<todayStr()&&(!r.due||r.due<=todayStr()));
 const btn=(action,title,id='',main=false)=>`<button type="button" class="btn btn-sm ${main?'btn-primary':''}" data-rt="${action}" data-key="${esc(id)}">${esc(title)}</button>`;
 function button(m){
  return btn('pick',pending(m.subject).some(r=>r.mid===m.id)?'已选回测 ✓':'选入回测',m.id);
 }
 function home(){
  const scheduledNow=store.subjects.filter(s=>scheduled(s.id,todayStr()));
  const count=rows().length-done().length;
  el('retestHome').innerHTML=`<div class="rtGrow"><b>三题回测 · 待测 ${count}</b><small>累计 · ${stats(done())}</small></div>`+
   scheduledNow.filter(s=>due(s.id).length).map(s=>btn('test',s.name+'回测 '+due(s.id).length+' 题',s.id,true)).join('')+
   btn('manage','选题 / 待测')+btn('stats','看统计');
 }
 let current,until=0,clock,editing;
 function timer(){
  const box=el('rtTime');
  if(!box)return;
  const left=Math.max(0,Math.ceil((until-Date.now())/1000));
  box.textContent=left?Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'10 分钟到，请核分';
 }
 dialog.addEventListener('close',()=>{clearInterval(clock);until=0});
 function frame(title,body,tabs=true){
  clearInterval(clock);
  dialog.innerHTML=`<div class="rtLine rtHead"><strong class="rtGrow">${esc(title)}</strong><b id="rtTime"></b>${btn('close','关闭')}</div>`+
   (tabs?'<div class="rtLine rtTabs">'+store.subjects.map(s=>btn('manage',s.name+' '+pending(s.id).length,s.id,s.id===current)).join('')+'</div>':'')+body+'<div class="rtError" role="alert"></div>';
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
 }
 function manage(s,mid=''){
  current=s||store.subjects.find(x=>due(x.id).length&&scheduled(x.id,todayStr()))?.id||store.subjects.find(x=>pending(x.id).length)?.id||'math';
  const list=pending(current);
  const available=store.mistakes.filter(m=>m.subject===current&&!list.some(r=>r.mid===m.id));
  const slots=Array.from({length:Math.max(0,3-list.length)},(_,i)=>`
   <section class="rtSlot"><b>第 ${list.length+i+1} 题</b>
   <select class="input" aria-label="选择错题"><option value="">纸卷题号或留空</option>${available.map(m=>`<option value="${esc(m.id)}" ${!i&&mid===m.id?'selected':''}>${esc(m.title)}</option>`).join('')}</select>
   <div class="rtLine"><div class="rtGrow"><input class="input" placeholder="或填卷名＋题号" aria-label="卷名与题号" maxlength="140"></div><input class="input" type="number" step="0.01" min="0.01" max="150" placeholder="原失分" aria-label="原失分"></div></section>`).join('');
  frame('选入下次回测',`<div class="rtStats">${name(current)} · ${list.length}/3　${stats(done().filter(r=>r.subject===current))}<small>新选题预计 ${next(current)||'下次同科'} 提醒。最多留 3 道，可以少选。</small></div>`+
   list.map(r=>`<section><div>${esc(r.title)}</div><div class="rtLine"><small class="rtGrow">失 ${r.loss} 分 · ${r.due||'下次同科'} 提醒</small>${btn('remove','移出',r.id)}</div></section>`).join('')+
   (list.length?btn('test','开始闭卷回测',current,true):'')+
   (slots?'<p>从错题本选题，或填纸卷题号。原失分＝满分减去上次得分。</p>'+slots+btn('save','保存选题','',true):'<p>本组已满，回测或移出后可继续选题。</p>')+btn('stats','看统计'));
 }
 function fail(msg){const node=dialog.querySelector('.rtError');node.textContent=msg;node.scrollIntoView({block:'nearest'})}
 function commit(){
  renderCurrentView();
  saveData();
 }
 function save(){
  const batch=[],old=pending(current);
  for(const slot of dialog.querySelectorAll('.rtSlot')){
   const mid=slot.querySelector('select').value;
   const [paper,points]=slot.querySelectorAll('input');
   const title=mid?ref(mid)?.title:paper.value.trim(),loss=Number(points.value);
   if(!mid&&!title&&!points.value)continue;
   if(!title||mid&&paper.value.trim())return fail('每行请选择一道错题或填写一个纸卷题号。');
   if(!points.checkValidity()||!loss)return fail('请填写原失分，范围为 0.01 到 150 分。');
   if([...old,...batch].some(r=>mid?r.mid===mid:r.title===title))return fail('同一道题只能选一次。');
   batch.push({id:crypto.randomUUID(),subject:current,mid,title,loss,date:todayStr(),due:next(current)});
  }
  if(!batch.length||batch.length+old.length>3)return fail('每科最多留 3 题，请检查选题数量。');
  store.retests??={};
  for(const r of batch)store.retests[r.id]=r;
  commit();manage(current);
 }
 function test(s,id=''){
  current=s;editing=id;
  const older=pending(s).filter(r=>r.date<todayStr());
  const list=id?[store.retests[id]]:older.length?older:pending(s);
  if(!list.length)return manage(s);
  frame(name(s)+(id?' · 修改得分':' · 闭卷回测'),'<p>先在纸上独立作答，再展开解析。只填原来丢掉的分里，这次拿回了多少。留空仍待测。</p>'+
   list.map((r,i)=>{
    const m=ref(r.mid);
    return `<section data-row="${esc(r.id)}"><b>第 ${i+1} 题 · 原失 ${r.loss} 分</b>
    <div class="rtText">${esc(m?.question||r.title)}</div>
    ${(m?.images||[]).map(url=>`<img alt="原题" src="${esc(url)}">`).join('')}
    ${m?.solution?`<details><summary>做完再看解析</summary><div class="rtText">${esc(m.solution)}</div></details>`:'<small>请对照原卷答案核分</small>'}
    <div class="rtLine">${btn('zero','没拿回')}${btn('full','全拿回')}<input class="input" type="number" step="0.01" min="0" max="${r.loss}" value="${r.gain??''}" placeholder="拿回分" aria-label="拿回分"> 分</div></section>`;
   }).join('')+btn('submit','保存得分','',true),false);
  if(!id){until=Date.now()+600000;timer();clock=setInterval(timer,500)}
 }
 function submit(){
  const changes=[];
  for(const node of dialog.querySelectorAll('[data-row]')){
   const field=node.querySelector('input'),r=store.retests[node.dataset.row];
   if(!r||r.removed||(!editing&&r.gain!=null))return fail('记录已变化，请重新打开。');
   if(!field.checkValidity()||Number(field.value)>r.loss)return fail('拿回分须在 0 和原失分之间。');
   if(field.value!=='')changes.push([r,Number(field.value)]);
  }
  if(!changes.length)return fail('请先给至少一道题核分。');
  for(const [r,gain] of changes){r.gain=gain;r.finished??=todayStr()}
  commit();report(stats(changes.map(([r])=>r)));
 }
 function report(result=''){
  const list=done().sort((a,b)=>b.finished.localeCompare(a.finished));
  frame('回测统计',`<div class="rtStats">${result?'本次'+result+'<br>':''}近 7 天 · ${stats(list.filter(r=>r.finished>=addDays(todayStr(),-6)))}<br>累计 ${list.length} 题 · ${stats(list)}<small>按每次回测的原失分累计，不计入考试总分。</small></div>`+
   store.subjects.map(s=>`<div class="rtLine"><span class="rtGrow">${s.name} · ${stats(list.filter(r=>r.subject===s.id))}</span>${btn('manage','待测 '+pending(s.id).length,s.id)}</div>`).join('')+
   list.map(r=>`<section><small>${r.finished} · ${name(r.subject)}</small>${esc(r.title)}<div class="rtLine"><b class="rtGrow">拿回 ${r.gain} / ${r.loss} 分</b>${btn('edit','改分',r.id)}</div></section>`).join(''),false);
 }
 function remind(t){
  const s=subject(t,todayStr());
  if(!s||!pending(s).some(r=>r.date<todayStr()))return false;
  frame(name(s)+' · 先回测吗？',`<p>上次留了 ${due(s).length||pending(s).filter(r=>r.date<todayStr()).length} 道题，先用 10 分钟闭卷做一遍。</p>`+btn('test','开始回测',s,true)+btn('skip','先开始原任务'),false);
  return true;
 }
 document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-rt]');
  if(!b)return;
  const k=b.dataset.key;
  switch(b.dataset.rt){
   case 'pick':if(ref(k))manage(ref(k).subject,k);break;
   case 'manage':manage(k);break;
   case 'save':save();break;
   case 'remove':if(store.retests[k]?.gain==null&&store.retests[k]){store.retests[k].removed=true;commit();manage(current)}break;
   case 'test':test(k);break;
   case 'zero':case 'full':{const f=b.parentElement.querySelector('input');f.value=b.dataset.rt==='zero'?0:f.max;break}
   case 'submit':submit();break;
   case 'stats':report();break;
   case 'edit':test(store.retests[k].subject,k);break;
   case 'close':dialog.close();break;
   case 'skip':dialog.close();el('startStudy').onclick(true);break;
  }
 });
 return {button,home,remind};
})();
