// 三年之约 · 轻触反馈。所有声音离线合成，和朗读音量相互独立。
window.SnySound=(()=>{
 const names=['水晶铃','木琴','气泡'];
 const get=k=>localStorage.getItem('sny-audio-'+k);
 const enabled=()=>localStorage.getItem('studyos_sfx_enabled')!=='false';
 const level=()=>Math.max(0,Math.min(100,Number(get('level')??72)));
 const style=()=>names[+get('style')]?+get('style'):0;
 let ctx,active,activeSrc,playToken=0,unlocked=false;
 function ensureCtx(){
  ctx??=new (window.AudioContext||window.webkitAudioContext)();
  return ctx;
 }
 function unbindUnlock(){
  ['pointerdown','touchstart','touchend','click','keydown'].forEach(ev=>window.removeEventListener(ev,unlockAudio,true));
 }
 function unlockAudio(){
  if(unlocked&&ctx&&ctx.state==='running'){unbindUnlock();return;}
  try{
   const c=ensureCtx();
   if(c.state==='running'){unlocked=true;unbindUnlock();return;}
   const b=c.createBuffer(1,1,22050),s=c.createBufferSource();
   s.buffer=b;s.connect(c.destination);
   try{s.start(0);}catch(_){}
   Promise.resolve(c.resume()).then(()=>{
    if(c.state==='running'){unlocked=true;unbindUnlock();}
   }).catch(()=>{});
  }catch(_){}
 }
 ['pointerdown','touchstart','touchend','click','keydown'].forEach(ev=>window.addEventListener(ev,unlockAudio,{capture:true,passive:true}));
 function samples(rate,ok,mode,combo=0){
  const data=new Float32Array(Math.ceil(rate*.42));
  const tau=2*Math.PI;
  function hit(start,freq,duration,amp,bend){
   const startIndex=Math.floor(start*rate);
   for(let i=0;i<duration*rate&&i+startIndex<data.length;i++){
    const t=i/rate;
    const phase=tau*freq*(t+bend*.035*(1-Math.exp(-t/.035)));
    const env=(1-Math.exp(-t/.0025))*Math.exp(-4.6*t/duration)*Math.min(1,(duration-t)/.018);
    const body=Math.sin(phase);
    const color=mode===0?.34*Math.sin(phase*2.012)+.13*Math.sin(phase*3.65)*Math.exp(-t*28):
     mode===1?.44*Math.sin(phase*2.76)*Math.exp(-t*28)+.18*Math.sin(phase*4.08)*Math.exp(-t*40):
     .17*Math.sin(phase*2);
    data[startIndex+i]+=amp*env*(body+color);
   }
  }
  // 前 13 题每次升一个半音，此后每次升半个半音，21 连击封顶。
  const steps=Math.min(20,Math.max(0,combo-1));
  const rise=Math.min(12,steps)+Math.max(0,steps-12)/2;
  const f=[ok?860:470,ok?630:360,ok?790:440][mode]*(ok?2**(rise/12):1);
  if(ok){
   hit(0,f*.78,.17,.78,mode===2?-.55:.025);
   hit(.079,f,.31,1,mode===2?-.46:.015);
   if(combo>=3)hit(.165,f*1.52,.2,.28,-.04);
  }else{
   hit(0,f,.165,.93,.22);
   hit(.106,f*.79,.21,1,.23);
  }
  let peak=.001;
  for(const v of data)peak=Math.max(peak,Math.abs(v));
  return data.map(v=>v*.84/peak);
 }
 async function play(ok,combo=0){
  if(!enabled()||!level())return;
  const myToken=++playToken;
  try{
   const c=ensureCtx();
   if(c.state!=='running'){
    await c.resume().catch(()=>{});
    if(myToken!==playToken||c.state!=='running')return;
   }
   unlocked=true;unbindUnlock();
   const data=samples(c.sampleRate,ok,style(),combo);
   const buffer=c.createBuffer(1,data.length,c.sampleRate);
   buffer.copyToChannel(data,0);
   const src=c.createBufferSource(),gain=c.createGain();
   src.buffer=buffer;gain.gain.value=level()/100;
   if(active)active.gain.setTargetAtTime(0,c.currentTime,.005);
   if(activeSrc){try{activeSrc.stop(c.currentTime+.02);}catch(_){}}
   active=gain;activeSrc=src;src.connect(gain).connect(c.destination);
   src.onended=()=>{src.disconnect();gain.disconnect();if(active===gain)active=null;if(activeSrc===src)activeSrc=null;};
   src.start(0);
  }catch(e){console.warn('提示音不可用',e);}
 }
 function label(){
  const btn=document.getElementById('btnSfx');
  if(btn)btn.textContent=enabled()&&level()?names[style()]+' '+level()+'%':'音效关';
 }
 function settings(){
  let d=document.getElementById('soundPanel');
  if(!d){
   d=document.createElement('dialog');d.id='soundPanel';
   d.style.cssText='width:min(92vw,360px);max-height:90dvh;overflow:auto;margin:auto;padding:18px;border-radius:16px;border:1px solid var(--border);color:var(--text);background:var(--card);box-shadow:0 12px 44px #0a193355;font-size:14px;text-align:left';
   document.body.append(d);
  }
  d.innerHTML=`<div style="display:flex;align-items:center;justify-content:space-between"><b>答题提示音</b><label><input type="checkbox" id="audioEnabled" ${enabled()?'checked':''}> 开启</label></div>
   <div style="display:flex;gap:6px;margin:14px 0">${names.map((n,i)=>`<button class="btn" data-tone="${i}" style="flex:1;padding:6px 2px;font-size:13px">${n}</button>`).join('')}</div>
   <label style="display:flex;align-items:center;gap:8px">音量<input id="soundLevel" type="range" min="0" max="100" step="1" style="flex:1;min-width:60px;accent-color:var(--primary)" value="${level()}"><output style="width:42px">${level()}%</output></label>
   <p style="font-size:12px;margin:8px 0 14px">连对逐题升调，21 连击封顶，答错后重置。英语朗读不变。</p>
   <button class="btn" style="width:100%;margin-bottom:10px" id="hearCombo">试听 6 连击 ↗</button>
   <div style="display:flex;justify-content:space-between;gap:6px"><button class="btn" id="hearRight">试听答对</button><button class="btn" id="hearWrong">试听答错</button><button class="btn btn-primary" id="soundDone">完成</button></div>`;
  const on=d.querySelector('#audioEnabled'),slider=d.querySelector('input[type=range]');
  const demo=d.querySelector('#hearCombo');
  let timer=null;
  function stopDemo(){
   clearTimeout(timer);timer=null;demo.textContent='试听 6 连击 ↗';
  }
  d.onclose=stopDemo;
  d.onpointerdown=e=>{if(e.target!==demo)stopDemo();};
  d.oninput=stopDemo;
  demo.onclick=()=>{
   if(timer!==null)return stopDemo();
   let streak=0;
   function advance(){
    if(!d.open||streak===6)return stopDemo();
    play(true,++streak);
    demo.textContent='停止试听 · '+streak+' 连击';
    timer=setTimeout(advance,460);
   }
   advance();
  };
  function update(){
   label();
   d.querySelectorAll('[data-tone]').forEach(b=>{
    b.setAttribute('aria-pressed',String(+b.dataset.tone===style()));
    b.style.outline=+b.dataset.tone===style()?'2px solid var(--primary)':'none';
   });
   d.querySelector('output').textContent=level()+'%';
   d.querySelectorAll('#hearRight,#hearWrong,#hearCombo').forEach(b=>b.disabled=!enabled()||!level());
  }
  on.onchange=()=>{localStorage.setItem('studyos_sfx_enabled',String(on.checked));update();if(on.checked)play(true);};
  slider.oninput=()=>{localStorage.setItem('sny-audio-level',slider.value);update();};
  slider.onchange=()=>play(true);
  d.querySelectorAll('[data-tone]').forEach(b=>b.onclick=()=>{localStorage.setItem('sny-audio-style',b.dataset.tone);update();play(true);});
  d.querySelector('#hearRight').onclick=()=>{stopDemo();play(true);};
  d.querySelector('#hearWrong').onclick=()=>{stopDemo();play(false);};
  d.querySelector('#soundDone').onclick=()=>d.close();
  update();if(!d.open)d.showModal();
 }
 window.addEventListener('storage',label);
 return {play,label,settings,samples};
})();

