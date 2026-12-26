/* 三年之约 · 成长与复盘 */
const ranks=['斗之气','斗者','斗师','大斗师','斗灵','斗王','斗皇','斗宗','斗尊','斗圣'];
const thresholds=[290,330,370,400,430,450,480,500,550,600];
const subjectName=id=>SUBJECT_META[id]?.name||id;
const topic=m=>(m.chapter||'未分类').split('·')[0].trim();
const attempts=()=>store.mistakes.flatMap(m=>(m.history||[]).map((h,i)=>({...h,i,subject:m.subject})));
const drills=()=>store.mistakes.flatMap(m=>m.drills||[]);
const ratio=(a,b)=>b?Math.round(100*a/b)+'%':'暂无记录';
function growthSummary(){
 const score=getLatestTotalScore(), i=thresholds.findLastIndex(x=>x<=score);
 const logs=Object.values(store.dailyLogs||{}),history=attempts();
 const medals=[
 ['初露锋芒','首次完成任务',logs.some(l=>l.completed?.length)],
 ['心无旁骛','累计专注 60 分钟',logs.reduce((n,l)=>n+(l.focusSeconds||0),0)>=3600],
 ['举一反三','独立答对一道变式',drills().some(d=>d.passed&&!d.assisted)],
 ['温故知新','闭卷复习通过 10 次',history.filter(h=>h.passed).length>=10],
 ['持之以恒','累计打卡 7 天',logs.filter(l=>l.completed?.length).length>=7],
 ['百尺竿头','较起点提升 100 分',score>=Number(store.profile.baselineTotal)+100]
 ];
 return {score,i,medals,level:ranks[i]||'起步',next:ranks[i+1]?`距${ranks[i+1]}还差 ${+(thresholds[i+1]-score).toFixed(1)} 分`:'已达斗圣'};
}
function studyPlan(){
 const due=getDueMistakes(),pool=getAllDueMistakesPool();
 const latest=store.examScores.at(-1)?.scores||{};
 const candidates=store.subjects.map(s=>{
   const gap=Math.max(0,s.target-(latest[s.id]??s.current));
   const loss=store.examScores.at(-1)?.lossSubject===s.id?4:0;
   const items=pool.filter(m=>m.subject===s.id),failed=items.filter(m=>m.history?.at(-1)?.passed===false).length;
   const ready=due.filter(m=>m.subject===s.id);
   return {...s,gap,failed,ready,weight:gap+loss+Math.min(5,failed)*2+Math.min(3,ready.length)};
 }).sort((a,b)=>b.weight-a.weight);
 const best=candidates.find(s=>s.ready.length)||candidates[0];
 if(!best)return '';
 const m=best.ready[0],minutes=best.ready.length*10;
 const reason=store.examScores.at(-1)?.lossSubject===best.id?'上次标记为主要失分科目。':'';
 return m?`<b>${esc(best.name)} · ${minutes} 分钟</b><p>距单科目标 ${best.gap} 分，今日还有 ${best.ready.length} 道。${reason}先做「${esc(topic(m))}」的基础步骤，卡住就看解析。${best.failed?'到期题中有 '+best.failed+' 道上次未通过。':''}</p><button class="btn btn-sm" data-review="${esc(m.id)}">开始复习 →</button>`:'今日定额已完成，整理错因或提前休息。';
}
let reportSpan=1, reportDate='';
function reportHTML(){
 const end=reportDate||todayStr(),start=addDays(end,1-reportSpan);
 const inside=h=>h.date>=start&&h.date<=end, reviews=attempts().filter(inside), practice=drills().filter(inside);
 const logs=Object.entries(store.dailyLogs||{}).filter(([date])=>inside({date})).sort(([a],[b])=>b.localeCompare(a));
 const done=logs.reduce((n,[,l])=>n+(l.completed?.length||0),0),sec=logs.reduce((n,[,l])=>n+(l.focusSeconds||0),0);
 const counts=[['完成任务',done+' 项'],['专注',Math.floor(sec/60)+' 分'],['复习通过',reviews.filter(h=>h.passed).length+' / '+reviews.length],['独立变式',practice.filter(h=>h.passed&&!h.assisted).length+' / '+practice.length]];
 const wrong=store.mistakes.filter(m=>m.history?.some(h=>inside(h)&&!h.passed)||m.drills?.some(h=>inside(h)&&!h.passed));
 return `<div class="snyLine"><div class="gTabs">${[1,7].map(n=>`<button class="pill ${reportSpan===n?'active':''}" data-range="${n}">${n===1?'日报':'周报'}</button>`).join('')}</div><input type="date" aria-label="报告截止日" id="reportDate" max="${todayStr()}" value="${end}"></div>
 <div class="mutedG">${start===end?end:start+' 至 '+end}</div>
 <div class="gMetrics">${counts.map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
 ${wrong.length?`<p>曾经卡住的知识点 · ${esc([...new Set(wrong.map(topic))].join('、'))}</p>`:''}
 ${logs.map(([d,l])=>l.note?`<p>${d}　${esc(l.note)}</p>`:'').join('')}
 <details><summary>分科复习明细</summary>${store.subjects.map(s=>{const r=reviews.filter(h=>h.subject===s.id);return `<p>${esc(s.name)}　通过 ${r.filter(h=>h.passed).length} / ${r.length} 次</p>`}).join('')}</details>`;
}
function dashboardPlus(){
 const {level,next,medals,i,score}=growthSummary();
 const elapsed=daysBetween(store.profile.planStartDate,todayStr()),total=daysBetween(store.profile.planStartDate,store.profile.examDate);
 el('heroDays').parentElement.classList.add('examRing');
 el('heroDays').parentElement.style.setProperty('--done',Math.min(1,Math.max(0,elapsed/Math.max(1,total)))*360+'deg');
 el('growth').innerHTML=`<div class="rankBar"><div><small>当前境界 · ${score} 分</small><h2>${level}</h2><span>${next}</span></div><button class="rankSeal" id="medals" aria-label="查看境界与成就">${medals.filter(m=>m[2]).length}/6<small>成就</small></button></div>
 <div class="planG"><div class="snyLine"><strong>今日提分建议</strong><small>结合分差、失分科目和复习记录</small></div>${studyPlan()}</div>`;
 el('report').innerHTML=reportHTML();
 el('medals').onclick=()=>{
   const box=el('medalBox');
   box.innerHTML=`<div class="snyLine"><h2>三年之约 · 成长记录</h2><button class="btn" onclick="this.closest('dialog').close()">关闭</button></div><p>跟随最近一次考试总分变化，打卡仅解锁成就。</p>
   <div class="levels">${ranks.map((name,k)=>`<div class="${i===k?'here':i>k?'past':''}">${name}<small>${thresholds[k]} 分</small></div>`).join('')}</div>
   <div class="badgesG">${medals.map(([name,desc,yes])=>`<div class="${yes?'past':''}"><b>${yes?'✦':'◇'} ${name}</b><small>${desc}</small></div>`).join('')}</div>`;
   box.showModal();
 };
}
function celebrate(){
 const g=growthSummary(),key='sny-earned-v1',now=[g.i,...g.medals.map(m=>+!!m[2])];
 try{
  const prev=JSON.parse(localStorage.getItem(key));
  localStorage.setItem(key,JSON.stringify(now));
  if(!prev)return;
  const k=now.findIndex((x,j)=>x>prev[j]);
  if(k<0)return;
  const pop=document.createElement('div');pop.className='rewardG';pop.role='status';
  pop.textContent='✦ '+(k?'解锁成就 · '+g.medals[k-1][0]:'突破至 '+g.level);
  document.body.append(pop);setTimeout(()=>pop.remove(),3300);
 }catch{}
}
function reviewFacts(m){
 const h=m.history||[],d=m.drills||[],last=h.filter(x=>x.passed).at(-1);
 return `<div class="factsG">复习 ${h.length} 次　未通过 ${h.filter(x=>!x.passed).length} 次　最近闭卷做对 ${last?.date||'暂无'}　变式独立通过 ${d.filter(x=>x.passed&&!x.assisted).length}/${d.length}</div>`;
}
function reviewStats(){
 const all=attempts();
 el('reviewStats').innerHTML=[0,1].map(i=>{
  const list=all.filter(h=>h.i===i);
  return `<span>第${i+1}次复习错误率 <b>${ratio(list.filter(h=>!h.passed).length,list.length)}</b>（${list.length} 题）</span>`;
 }).join('')+`<span>重复未通过 <b>${store.mistakes.filter(m=>m.history?.filter(h=>!h.passed).length>=2).length} 题</b></span>`;
}

/* 本地出题，每次改变参数或题干。数值题按题设单位填写。 */
function exercise(m,seed){
 const c=m.chapter||'', n=2+seed%7, b=n+1;
 if(/解三角形/.test(c))return [`三角形中两边长分别为 ${n} 和 ${b}，夹角为 30°。求面积。`,n*b/4,'S = ab sin C / 2，sin 30° = 1/2。'];
 if(/立体几何/.test(c)){
  if(/二面角|翻折/.test(c))return [`二面角的棱为 l，O 在 l 上。两面内分别作 OA、OB 垂直于 l，∠AOB = ${n*10}°。这个二面角是多少度？`,n*10,'两条射线在各自半平面内且垂直于棱，其夹角就是二面角的平面角。'];

  return [`平面内有两个不共线向量 (${n},0,1)、(0,1,0)，法向量为 (1,0,z)。求 z。`,-n,'法向量与两个向量的数量积均为 0，故 z 与第一向量的横坐标互为相反数。'];
 }
 if(/圆锥曲线|椭圆/.test(c))return [`椭圆 x²/${b*b} + y²/${2*n+1} = 1，求半焦距 c。`,n,'c² = a² − b²，注意半焦距取正值。'];
 if(/三角函数/.test(c))return [`函数 y = sin(${n}x) 的最小正周期为 2π/k，求正数 k。`,n,'最小正周期为 2π/|ω|。'];
 if(/函数/.test(c))return [`奇函数 f(x) 满足 f(${n}) = ${b}，求 f(−${n})。`,-b,'奇函数满足 f(−x) = −f(x)。'];
 if(/直线与圆/.test(c))return [`两个圆的半径分别是 ${n} 和 ${b}，两圆外切。圆心距是多少？`,n+b,'外切时圆心距等于两半径之和。'];
 if(/直方图/.test(c))return [`频率分布直方图中，组距为 5，纵轴为频率/组距，一组的高度为 0.0${n}。该组频率是多少？用小数作答。`,n/20,'频率等于矩形面积，即组距乘高度。'];
 if(/概率/.test(c))return [`独立试验 ${n*2} 次，每次成功概率为 0.5。成功次数的数学期望是多少？`,n,'二项分布的期望 E(X)=np。'];
 if(/圆周运动/.test(c))return [`圆锥摆角速度 ${n} rad/s，轨道半径 0.5 m，向心加速度是多少 m/s²？`,n*n/2,'向心加速度 a = ω²r。'];
 if(/动量|碰撞/.test(c))return [`光滑水平面上，1 kg 小车以 ${2*n} m/s 撞上静止的同质量小车并粘在一起。共同速度大小是多少 m/s？`,n,'水平方向动量守恒，mv = 2mu。'];
 if(/机械能/.test(c))return [`重物由静止自由下落 ${n*n/20} m，g 取 10 m/s²，忽略阻力。速度大小是多少 m/s？`,n,'由 mgh = mv²/2 得 v = √(2gh)。'];
 if(/平抛/.test(c))return [`物体以 ${n} m/s 水平抛出，下降 20 m 时水平位移是多少 m？取 g=10 m/s²，忽略阻力。`,2*n,'由 h=gt²/2 得 t=2 s，再用 x=v₀t。'];
 if(/热化学|盖斯/.test(c))return [`已知 A → B 的 ΔH₁ = −${n*10} kJ/mol，B → C 的 ΔH₂ = +10 kJ/mol。A → C 的 ΔH 是多少 kJ/mol？`,(1-n)*10,'两式相加，消去中间物质 B，焓变带符号相加。'];
 if(/物质结构/.test(c))return [`某中性原子含 ${n+6} 个质子、${n+7} 个中子，质量数是多少？`,2*n+13,'质量数 = 质子数 + 中子数。'];
 if(/实验基本/.test(c))return [`配制 500 mL、${n/10} mol/L 的 NaCl 溶液，需要 NaCl 多少 mol？`,n/20,'n = cV，体积用 L 表示。'];
 if(/元素性质/.test(c))return [`某主族元素原子的最外层电子数为 ${n}，核外电子排布为 2、8、${n}。其原子序数是多少？`,10+n,'中性原子的核外电子总数等于原子序数。'];
 if(/阅读理解/.test(c)){
  const [passage,q,yes,no,why]=[
   ['Mia walked past the crowded bus stop and unlocked her bike.','How did Mia most likely travel?','By bike.','By bus.','unlocked her bike 是行动依据。bus stop 只是路过的地点。'],
   ['The library usually closes at six, but this Friday it will stay open until eight.','When will it close this Friday?','At eight.','At six.','but 后是周五的例外。six 是平时的时间。'],
   ['Leo had never cooked before. After three failed attempts, he tried again.','What can we infer about Leo?','He keeps trying.','He gives up easily.','tried again 表明坚持。failed 描述结果，不能推出他放弃。'],
   ['Admission is free for students with a school ID. Other visitors pay five dollars.','Who can enter free of charge?','Students with a school ID.','All visitors.','with a school ID 是限制条件。All 偷换范围。']
  ][seed%4];
  const flip=seed%3===1;
  return [passage+'\n'+q+'\nA. '+(flip?no:yes)+'\nB. '+(flip?yes:no),flip?'B':'A','定位句：'+passage+'\n'+why];
 }
 return null;
}
function linkedModel(m){
 const exact=store.models.find(x=>x.id===m.modelId);
 if(exact)return exact;
 const t=topic(m);
 return store.models.find(x=>x.subject===m.subject&&(x.tags||[]).includes(t));
}
function practiceButton(m){
 if(!exercise(m,0)&&!m.variant)return '';
 return `<button class="btn btn-sm btn-primary" data-practice="${esc(m.id)}">练一道变式</button>`;
}
let nextSeed=Math.floor(Math.random()*70);
function practice(id){
 const m=store.mistakes.find(x=>x.id===id);
 if(!m)return;
 const box=el('practiceBox'),mod=linkedModel(m);
 const seed=nextSeed++,q=exercise(m,seed);
 let assisted=false;
 box.innerHTML=`<div class="snyLine"><strong>${esc(topic(m))} · 基础变式</strong><button class="btn" id="endPractice">返回原题</button></div>
 <p class="mutedG">变式成绩单独记录，原题仍按闭卷结果排期。</p>
 ${mod?`<button class="btn btn-sm" id="drillModel">${mod.id===m.modelId?'原题模型':'同专题模型'} · ${esc(mod.title)}</button><div id="drillFrame"></div>`:''}
 <p class="questionG">${esc(q?q[0]:m.variant)}</p>
 ${q?`<form id="checkDrill"><input class="input" required autocomplete="off" aria-label="变式答案" placeholder="${typeof q[1]==='number'?'只填数字，可填分数':'填写选项字母'}"><button class="btn btn-primary">提交答案</button></form>`:'<p>此题按原有变式自行核对。</p>'}
 <div id="answerG" aria-live="polite"></div><button class="btn btn-sm" id="hintG">查看${q?'提示':'原题解析'}</button>`;
 if(!box.open)box.showModal();
 el('endPractice').onclick=()=>box.close();
 if(mod)el('drillModel').onclick=()=>{
   const slot=el('drillFrame');
   if(slot.firstChild){slot.replaceChildren();return;}
   assisted=true;
   const frame=document.createElement('iframe');
   frame.onload=()=>syncIframeTheme(frame);frame.src=mod.url;frame.title=mod.title;slot.append(frame);
 };
 el('hintG').onclick=()=>{assisted=true;el('answerG').textContent=q?q[2]:m.solution;};
 if(!q)return;
 const form=el('checkDrill'),input=form.querySelector('input');
 input.focus();
 form.onsubmit=e=>{
  e.preventDefault();
  if(input.disabled)return;
  const raw=input.value.trim().replace(/−/g,'-').toUpperCase();
  const [x,y='1']=raw.split('/');
  if(typeof q[1]==='number'?!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:\/\d+)?$/.test(raw)||!Number(y):!['A','B'].includes(raw)){
   el('answerG').textContent='请检查答案格式后再提交。';return;
  }
  const passed=typeof q[1]==='number'?Math.abs(Number(x)/Number(y)-q[1])<1e-7:raw===q[1];
  input.disabled=true;el('hintG').hidden=true;
  const current=store.mistakes.find(v=>v.id===id);
  if(!current)return box.close();
  (current.drills??=[]).push({id:crypto.randomUUID?.()||String(Date.now())+Math.random(),date:todayStr(),passed,assisted,seed});
  el('answerG').textContent=(passed?(assisted?'借助提示答对':'独立答对'):'再想一想')+' · 答案 '+q[1]+'\n'+q[2];
  const btn=form.querySelector('button');btn.type='button';btn.textContent='换一道';btn.onclick=()=>practice(id);
  saveData();celebrate();
 };
}

/* 以最近一次共同版本为基准，逐项合并。没有共同版本时优先保留较新的快照。 */
function sameG(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameG(a[k],b[k]));
}
function reconcile(base,a,b,key='',preferA=true){
 if(sameG(a,b)||sameG(base,b))return a;
 if(sameG(base,a))return b;
 if(key==='focusSeconds'&&typeof a==='number'&&typeof b==='number')return Math.max(a,b,a+b-(base||0));
 if(key==='updatedAt')return [a,b].sort().at(-1);
 if(Array.isArray(a)&&Array.isArray(b)){
  const old=Array.isArray(base)?base:[];
  if(key==='completed')return [...new Set([...a,...b])].filter(x=>!old.includes(x)||a.includes(x)&&b.includes(x));
  if(key==='history')return [...new Map([...a,...b].map(h=>[h.date+'|'+h.passed,h])).values()].sort((x,y)=>x.date.localeCompare(y.date));
  if([...a,...b,...old].every(o=>o?.id)){
   const map=list=>new Map(list.map(o=>[o.id,o]));
   const [x,y,z]=[a,b,old].map(map);
   return [...new Set([...x.keys(),...y.keys()])].map(id=>reconcile(z.get(id),x.get(id),y.get(id),id,preferA)).filter(Boolean);
  }
 }
 if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){
  return Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].map(k=>[k,reconcile(base?.[k],a[k],b[k],k,preferA)]).filter(([,v])=>v!==undefined));
 }
 return preferA?a:b;
}
function cachedG(k){try{return JSON.parse(localStorage.getItem(k));}catch{return null;}}
function setG(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true;}catch{return false;}}

function contentG(x){if(!x)return null;const {updatedAt,...data}=x;return data;}
function differs(a,b){return !sameG(contentG(a),contentG(b));}
function archiveG(data,label){
 const key='sny-recovery';
 const list=cachedG(key)||[];
 if(!list.some(x=>!differs(data,x.data))){
  if(!setG(key,[{at:nowStamp(),label,data},...list].slice(0,4)))throw Error('备份空间不足');
 }
}
function combineG(local,remote,source){
 if(!remote?.profile||!Array.isArray(remote.mistakes)||!Array.isArray(remote.subjects)||!Array.isArray(remote.examScores)||!differs(local,remote))return local;
 const base=cachedG('sny-base-'+source);
 if(base&&!differs(remote,base))return local;
 if(base&&!differs(local,base))return remote;
 const win=String(local.updatedAt||'')>=String(remote.updatedAt||'');
 archiveG(local,'合并前 · 本机');archiveG(remote,'合并前 · '+(source==='api'?'桌面':'云端'));
 if(!base){
  const winner=(cachedG('sny-pending')||win)?local:remote;
  const other=winner===local?remote:local;
  const joined=structuredClone(winner);
  for(const field of ['mistakes','examScores','flashcards','models']){
   if(!Array.isArray(joined[field]))continue;
   const ids=new Set(joined[field].map(x=>x.id));
   joined[field].push(...(other[field]||[]).filter(x=>!ids.has(x.id)));
  }
  if(other.retests)joined.retests={...other.retests,...winner.retests};
  joined.dailyLogs={...other.dailyLogs,...winner.dailyLogs};
  joined.examScores.sort((a,b)=>a.date.localeCompare(b.date));
  for(const s of joined.subjects)s.current=joined.examScores.at(-1)?.scores?.[s.id]??s.current;
  return joined;
 }
 const data=reconcile(base,local,remote,'',win);
 data.examScores.sort((a,b)=>a.date.localeCompare(b.date));
 for(const s of data.subjects)s.current=data.examScores.at(-1)?.scores?.[s.id]??s.current;
 return data;
}
let activeSync=null,queuedG=false;
async function syncRound(){
 const localHost=isLocalServerHost();
 const startStore=structuredClone(store);
 const [api,row]=await Promise.all([
  localHost?fetch('/api/data',{cache:'no-store',signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.json():null).catch(()=>null):null,
  window.StudyCloud?StudyCloud.pull('main_store').catch(()=>undefined):undefined
 ]);
 if(differs(store,startStore)){queuedG=true;return false;}
 const cloud=row?.payload,pending=cachedG('sny-pending');
 let merged=combineG(store,api,'api');
 merged=combineG(merged,cloud,'cloud');
 if(differs(merged,store)){
  store=merged;setG(OFFLINE_STORE_KEY,store);renderCurrentView();celebrate();
 }
 const snapshot=structuredClone(store);
 const sameLocal=api&&!differs(snapshot,api);
 let localOK=!!sameLocal,cloudOK=!!cloud&&!differs(cloud,snapshot);
 if(api)setG('sny-base-api',api);
 if(cloud)setG('sny-base-cloud',cloud);
 if(localHost&&api&&!sameLocal){
  localOK=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(snapshot)}).then(r=>r.ok?r.json():null).then(r=>!!r?.ok).catch(()=>false);
  if(localOK)setG('sny-base-api',snapshot);
 }
 if(row!==undefined&&!cloudOK&&(!row||cloud?.profile)){
  cloudOK=await StudyCloud.push('main_store',snapshot,row?.updated_at??null).catch(()=>false);
  if(cloudOK)setG('sny-base-cloud',snapshot);
 }
 if(cloudOK&&(!localHost||localOK)&&!differs(store,snapshot))setG('sny-pending',false);
 const state=cloudOK&&(!localHost||localOK)?'已同步':localOK?'本地已存 · 云端待同步':cloudOK?'云端已存 · 桌面待同步':'离线 · 待同步';
 setSyncText(state);
 el('btnManualRefresh').textContent=cloudOK?'已同步':localOK?'本地已存':'待同步';
 el('sidebarSyncBtn').textContent='刷新同步 ('+(window.APP_CLIENT_VERSION||'v37')+')';
 return cloudOK&&(!localHost||localOK);
}
function syncDataInBackground(force=false){
 if(activeSync){if(force)queuedG=true;return activeSync;}
 activeSync=(async()=>{
  let ok=false;
  do{queuedG=false;try{ok=await syncRound();}catch(e){console.warn(e);setSyncText('同步暂停，请检查备份空间与连接');}}while(queuedG);
  return ok;
 })().finally(()=>activeSync=null);
 return activeSync;
}
async function saveData(msg){
 store.updatedAt=nowStamp();celebrate();
 const saved=setG(OFFLINE_STORE_KEY,store);
 setG('sny-pending',true);
 if(msg&&saved)showToast(msg);
 if(!saved)showToast('本机缓存不足，请导出备份');

 return syncDataInBackground(true);
}

function downloadG(data,name){
 const link=document.createElement('a');
 link.download='三年之约-'+name+'.json';link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function recoveryG(){
 const list=cachedG('sny-recovery')||[];
 el('recoveryList').innerHTML=`<button class="btn btn-sm" id="dumpG">导出当前数据</button><p>本机保留最近 4 份合并前的副本。下方可分别下载。</p>${list.map((v,i)=>`<button class="btn btn-sm" data-dump="${i}">${esc(v.at)} ${esc(v.label)}</button>`).join('')||'暂无冲突备份'}`;
 el('dumpG').onclick=()=>downloadG(store,todayStr());
 el('recoveryList').querySelectorAll('[data-dump]').forEach(b=>b.onclick=()=>downloadG(list[b.dataset.dump].data,'备份'+b.dataset.dump));
}

function installGrowth(){
 document.body.insertAdjacentHTML('beforeend','<dialog class="gDialog" id="practiceBox"></dialog><dialog class="gDialog" id="medalBox"></dialog>');
 el('practiceBox').onclose=()=>{
  el('practiceBox').replaceChildren();
  document.querySelectorAll('[data-mid]').forEach(card=>{
   const m=store.mistakes.find(x=>x.id===card.dataset.mid),facts=card.querySelector('.factsG');
   if(m&&facts)facts.outerHTML=reviewFacts(m);
  });
 };
 document.addEventListener('click',e=>{
   const btn=e.target.closest('[data-practice],[data-review],[data-range],[data-day]');
   if(!btn)return;
   const {practice:id,review,range,day}=btn.dataset;
   if(id)practice(id);
   if(review){
    switchView('review');
    const item=[...document.querySelectorAll('#reviewDueContainer [data-mid]')].find(x=>x.dataset.mid===review);
    item?.scrollIntoView({block:'center'});item?.classList.add('pickedG');
   }
   if(range||day){
    reportSpan=Number(range||1);
    if(day){reportDate=day;switchView('dashboard');switchDashPage('tools');}
    el('report').innerHTML=reportHTML();el('report').scrollIntoView({block:'center'});
   }
 });
 el('report').onchange=e=>{if(e.target.id==='reportDate'&&e.target.validity.valid){reportDate=e.target.value;el('report').innerHTML=reportHTML();}};
 el('recovery').ontoggle=recoveryG;
 el('chartSubject').onchange=drawScoreChart;
 el('fullStudy').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{el('studyDialog').classList.toggle('screenG');}
 };
 el('studyDialog').onclose=()=>{
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  el('studyDialog').classList.remove('screenG');
 };
 document.addEventListener('fullscreenchange',()=>el('fullStudy').textContent=document.fullscreenElement?'退出全屏':'全屏');
 el('dailyNoteInput').addEventListener('input',()=>{el('report').innerHTML=reportHTML();});
 
 const paths=['M3 10 12 3l9 7v11h-6v-7H9v7H3Z','M4 11a8 8 0 1 1 2 7M4 5v6h6M12 8v5l3 2','M13 2 4 14h7l-1 8 10-12h-8Z','M9 3h6M10 3v7L4 20h16l-6-10V3M8 14h8','M4 3v18h17M8 16v-5m5 5V6m5 10V9'];
 for(const selector of ['.nav-left','.mt-ico']){
  document.querySelectorAll(selector).forEach((n,i)=>{
   const label=n.matches('.nav-left')?n.textContent.trim().split(' ').slice(1).join(' '):'';
   n.innerHTML=`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>${esc(label)}`;
  });
 }
}

