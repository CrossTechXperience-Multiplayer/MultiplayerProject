const screen=document.querySelector('#screen'),err=document.querySelector('#error');
const format=n=>Number(n).toLocaleString(),safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const btn=(label,page,cls='')=>`<button type="button" class="${cls}" data-page="${page}">${label}</button>`;
const field=(key,label,type='text',value='')=>`<label for="${key}">${label}</label><input id="${key}" name="${key}" type="${type}" value="${safe(value)}" required autocomplete="${key==='nickname'?'nickname':key==='password'?(location.hash==='#register'?'new-password':'current-password'):'email'}" maxlength="${key==='nickname'?32:key==='password'?128:254}">`;
const portal='<div class="portal" aria-hidden="true">'+['c40c51fb22ce5854','f166f147b2ef6310','d5042f9917dd02c5','457fabba0a3d2d5a','e274e9dde0bc600a','6a464c9473881dfb','8240431b5e2a4c17'].map(a=>'<img alt="" src="/art/'+a+'.svg">').join('')+'</div>';
async function api(path,body){const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const data=await r.json();if(!r.ok)throw Error(data.error);return data}
let period='weekly',generation=0;
let controllerUrl,previewRound;
async function enterGame(autoJoinGuest=false){
 if(previewRound){
  await api('simulate',{room:new URLSearchParams(location.search).get('room')||''});
  go('results');
  return;
 }
 if(!controllerUrl){
  const form=screen.querySelector('form');
  const status=document.createElement('p');
  status.setAttribute('role','status');
  status.textContent='The game will open here once it’s connected.';
  form.replaceWith(status);
  status.insertAdjacentHTML('afterend',btn('View leaderboard','board'));
  return;
 }
 const target=new URL(controllerUrl,location.origin);
 for(const [key,value] of new URLSearchParams(location.search))target.searchParams.set(key,value);
 const {gameToken}=await api('me'); // fresh: the guest may have just been created
 if(gameToken)target.searchParams.set('portal',gameToken);
 if(autoJoinGuest && gameToken && target.origin===location.origin)sessionStorage.setItem('lumora.guestJoin',gameToken);
 location.replace(target.href);
}
const go=p=>location.hash=p;
const panel=(value,label)=>`<div class="panel"><b>${value}</b><small>${label}</small></div>`;
async function render(){
 const version=++generation;err.textContent='';
 try{
 const state=await api('me'),p=state.player,r=p?await api('result'):null,guest=!p?.email;
 controllerUrl=state.controllerUrl;
 previewRound=state.previewRound;
 let page=location.hash.slice(1)||'entry',html='';
 if(page==='ready'||(['results','saved'].includes(page)&&!r))page='entry';
 if(page==='saved'&&guest)page='results';
 if(page==='entry'&&p?.email)page='returning';
 const save=guest?btn('Save My Progress','register','primary'):'';
 if(page==='entry')html=portal+'<h1>Your adventure begins here.</h1><p>Countless worlds. Endless possibilities.</p><form data-action="guest">'+field('nickname','Explorer name')+'<button class="primary">Play as Guest →</button></form><small>No account required.</small>'+btn('Create an account','register')+btn('Already an explorer? Log in','login','link');
 if(page==='returning')html=portal+'<h1>Welcome, '+safe(p.nickname)+'</h1><form data-action="play"><button class="primary">Play →</button></form>'+btn('View leaderboard','board')+'<form data-action="logout"><button class="link">Sign out</button></form>';
 if(page==='login'||page==='register'){const reg=page==='register';html='<div class="symbol">'+(reg?'✦':'↺')+'</div><h1>'+(reg?'Become an Explorer':'Welcome back')+'</h1><p>'+(reg?'Create an account to save your points.':'Log in to recover your progress.')+'</p><form data-action="'+page+'">'+(reg?field('nickname','Explorer name','text',p?.nickname||''):'')+field('email','Email','email')+field('password',reg?'Password (8+ characters)':'Password','password')+'<button class="primary">'+(reg?'Create Account':'Log in')+'</button></form>'+btn(reg?'Already an explorer? Log in':'New explorer? Create an account',reg?'login':'register','link')+btn('Back',r?'results':'entry','link')}
 if(page==='results')html='<small>ADVENTURE COMPLETE</small><div class="symbol">✦</div><p>You earned</p><div class="points" id="counter">'+format(r.points)+'</div><small>POINTS</small>'+panel('#'+r.placement,'In this game')+'<div class="pair">'+panel(r.weekly?'#'+r.weekly:'—','Weekly rank')+panel(r.monthly?'#'+r.monthly:'—','Monthly rank')+'</div>'+(guest?'<small>Guest ranks are provisional until saved.</small>'+save+btn('Already have an account? Log in','login','link'):'<p>✓ Progress saved</p>')+btn('View Leaderboard','board');
 if(page==='saved')html='<div class="symbol saved">✓</div><h1>Progress saved</h1><p>Your adventure is now part of the Lumora multiverse.</p>'+panel(format(r.points),'Points saved')+btn('View Leaderboard','board','primary')+btn('Back to results','results');
 if(page==='board'){const rows=await api('leaderboard?period='+period);html='<h1>Hall of Legends</h1><p>The greatest explorers of the multiverse.</p><div class="tabs">'+['weekly','monthly','all-time'].map(t=>btn(t[0].toUpperCase()+t.slice(1),'period-'+t,t===period?'active':'')).join('')+'</div><div class="podium">'+[1,0,2].map(i=>rows[i]?`<div class="pod ${['gold','silver','bronze'][i]}">#${rows[i].rank}<p>${safe(rows[i].nickname)}</p><b>${format(rows[i].points)}</b></div>`:'<div></div>').join('')+'</div>'+rows.slice(3).map((x,i)=>`<div class="row">#${x.rank} <span>${safe(x.nickname)}</span><b>${format(x.points)}</b></div>`).join('')+(rows.length?'':'<p>No scores yet this period.</p>')+(r?save:'')+btn(r?'Back to results':'Back',r?'results':'entry','link')}
 if(version!==generation)return;screen.innerHTML=html||btn('Open portal','entry');screen.getAnimations().forEach(a=>{a.cancel();a.play()});
 const counter=document.querySelector('#counter');if(counter&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const start=performance.now();function tick(t){const f=Math.min(1,(t-start)/450);counter.textContent=format(Math.round(r.points*f));if(f<1&&counter.isConnected)requestAnimationFrame(tick)}requestAnimationFrame(tick)}
 }catch(e){err.textContent=e.message}
}
screen.onclick=e=>{const page=e.target.closest('button')?.dataset.page;if(page?.startsWith('period-')){period=page.slice(7);render()}else if(page)go(page)};
screen.onsubmit=async e=>{e.preventDefault();const form=e.target,action=form.dataset.action,button=form.querySelector('button');button.disabled=true;err.textContent='';try{
 if(action==='play'){await enterGame();return}
 const data=Object.fromEntries(new FormData(form));
 const before=['login','register'].includes(action)&&(await api('me')).player?await api('result'):null;
 await api(action,data);
 if(action==='guest'||(action!=='logout'&&!before)){await enterGame(action==='guest');return}
 const next=action==='logout'?'entry':'saved';if(location.hash==='#'+next)await render();else go(next);
 }catch(e){err.textContent=e.message}finally{button.disabled=false}};
window.onhashchange=render;render();
