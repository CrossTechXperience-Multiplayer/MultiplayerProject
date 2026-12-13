import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomUUID,randomBytes,createHash,createHmac,scryptSync,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
process.chdir(new URL('.',import.meta.url).pathname.replace(/^\/(\w:)/,'$1').split('/').map(decodeURIComponent).join('/'));
const prod=process.env.NODE_ENV==='production', demo=!prod&&process.env.SIMULATOR==='1';
const ttl=Number(process.env.GUEST_HOURS||24)*3600000;
if(!Number.isFinite(ttl)||ttl<=0) throw Error('Invalid GUEST_HOURS');
const mysql=process.env.MYSQL_URL;
const mysqlOptions={uri:mysql};
if(mysql&&process.env.INTEGRATED==='1')mysqlOptions.database=process.env.GAME_DATABASE||'lumora_live';
if(mysql&&process.env.MYSQL_PUBLIC_KEY_FILE)mysqlOptions.serverPublicKey=await readFile(process.env.MYSQL_PUBLIC_KEY_FILE,'utf8');
const db=mysql?await (await import('mysql2/promise')).default.createConnection(mysqlOptions):new DatabaseSync(process.env.DB_FILE||'portal.sqlite');
const query=async(sql,...args)=>mysql?(args.length?await db.execute(sql,args):await db.query(sql))[0]:db.prepare(sql).all(...args);
if(!mysql) db.exec('PRAGMA foreign_keys=ON');
for(const q of (await readFile('001-schema.sql','utf8')).split(';').filter(x=>x.trim())) await query(q);
const digest=x=>createHash('sha256').update(x).digest('hex');
// Game handoff token: the portal signs {id,nickname,exp} with GAME_SECRET; the game server verifies it and posts /api/finish for that id.
const gameToken=(p,exp)=>{if(!process.env.GAME_SECRET)return null;const body=Buffer.from(JSON.stringify({id:p.id,nickname:p.nickname,exp})).toString('base64url');return body+'.'+createHmac('sha256',process.env.GAME_SECRET).update(body).digest('base64url')};
function fail(message,status=400){throw Object.assign(Error(message),{status})}
function name(v){if(typeof v!=='string'||!/^([\p{L}\p{N} _.-]){1,32}$/u.test(v.trim())||!v.trim()||/^(admin|moderator)$/i.test(v.trim()))fail('Choose a different explorer name (1–32 characters).');return v.trim()}
function periodStart(period,now=Date.now()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const val=k=>Number(parts.find(p=>p.type===k).value);
 const day=new Date(Date.UTC(val('year'),val('month')-1,val('day')));
 if(period==='weekly')day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
 else if(period==='monthly')day.setUTCDate(1);else if(period==='all-time')return 0;else fail('Unknown period');
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',hour:'2-digit',hourCycle:'h23'}).format(day));
 return +day-hour*3600000;
}
async function board(period,guest=''){
 const rows=await query('SELECT p.id,p.nickname,MAX(r.points) AS points FROM results r JOIN players p ON p.id=r.player LEFT JOIN accounts a ON a.player=p.id WHERE r.finished>=? AND (a.player IS NOT NULL OR p.id=?) GROUP BY p.id,p.nickname ORDER BY points DESC,p.id ASC',periodStart(period),guest);
 let rank=0;
 return rows.map((row,index)=>{
  if(index===0||rows[index-1].points!==row.points)rank=index+1;
  return {...row,rank};
 });
}
async function record(b){
 for(const key of ['matchId','playerId','world','room'])if(typeof b[key]!=='string'||b[key].length>64||(key!=='room'&&!b[key]))fail('Invalid '+key);
 if(![b.points,b.placement].every(Number.isSafeInteger)||b.points<0||b.placement<1||Math.max(b.points,b.placement)>2147483647)fail('Invalid score');
 const guest=guestPlayers.get(b.playerId);
 if(guest){
  if(guest.expires<=Date.now())fail('Guest session expired',410);
  if(guest.result?.matchId===b.matchId){if(guest.result.points!==b.points||guest.result.placement!==b.placement)fail('Result already recorded',409);return}
  guest.result={...b,finished:Date.now()};return;
 }
 if(!(await query('SELECT id FROM players WHERE id=?',b.playerId)).length)fail('Unknown player',404);
 let [match]=await query('SELECT * FROM matches WHERE id=?',b.matchId);
 if(!match){const end=Date.now(),start=b.started??end;if(!Number.isSafeInteger(start)||start<0||start>end)fail('Invalid match start');await query('INSERT INTO matches VALUES(?,?,?,?,?)',b.matchId,b.world,b.room,start,end);match={finished:end}}
 else if(match.world!==b.world||match.room!==b.room)fail('Match details conflict',409);
 const [old]=await query('SELECT * FROM results WHERE player=? AND game=?',b.playerId,b.matchId);
 if(old){if(old.points!==b.points||old.placement!==b.placement)fail('Result already recorded',409);return}
 await query('INSERT INTO results VALUES(?,?,?,?,?)',b.playerId,b.matchId,b.points,b.placement,match.finished);
}
const attempts=new Map();
const guestSessions=new Map(),guestPlayers=new Map();
function forgetGuest(g){guestSessions.delete(g.key);guestPlayers.delete(g.id)}
const sweep=setInterval(()=>{for(const g of guestPlayers.values())if(g.expires<=Date.now())forgetGuest(g)},60000);
sweep.unref();
async function api(req,res,path,url,b){
 const token=/\blumora=([a-f0-9]{64})\b/.exec(req.headers.cookie||'')?.[1]||'';
 const now=Date.now();
 await query('DELETE FROM sessions WHERE expires<=?',now);
 await query('DELETE FROM players WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE accounts.player=players.id) AND NOT EXISTS (SELECT 1 FROM sessions WHERE sessions.player=players.id)');
 let guest=guestSessions.get(digest(token));
 if(guest&&guest.expires<=now){forgetGuest(guest);guest=null}
 const [stored]=await query('SELECT p.id,p.nickname,a.email FROM sessions s JOIN players p ON p.id=s.player LEFT JOIN accounts a ON a.player=p.id WHERE s.token=?',digest(token));
 const me=guest?{id:guest.id,nickname:guest.nickname}:stored;
 async function session(id,registered){
  const raw=randomBytes(32).toString('hex'),age=registered?30*86400000:ttl;
  await query('DELETE FROM sessions WHERE token=?',digest(token));
  await query('INSERT INTO sessions VALUES(?,?,?)',digest(raw),id,now+age);
  res.setHeader('Set-Cookie','lumora='+raw+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+Math.floor(age/1000)+(prod?'; Secure':''));
 }
 if(req.method==='GET'){
  if(path==='me')return {player:me||null,controllerUrl:process.env.CONTROLLER_URL||null,previewRound:demo&&!process.env.CONTROLLER_URL,gameToken:me?gameToken(me,guest?guest.expires:now+ttl):null};
  if(path==='leaderboard')return (await board(url.searchParams.get('period')||'weekly')).slice(0,10);
  if(path==='result'&&guest){
   if(!guest.result)return null;
   const {points,placement,finished}=guest.result,r={points,placement};
   for(const p of ['weekly','monthly'])r[p]=finished<periodStart(p)?0:1+(await board(p)).filter(x=>x.points>points).length;
   return r;
  }
  if(path==='result'&&me){const [r]=await query('SELECT * FROM results WHERE player=? ORDER BY finished DESC,game LIMIT 1',me.id);if(!r)return null;
   for(const p of ['weekly','monthly'])r[p]=(await board(p,me.id)).find(x=>x.id===me.id)?.rank??0;return r}
  fail('Unavailable',404);
 }
 if(path==='finish'){if(!process.env.GAME_SECRET||!timingSafeEqual(Buffer.from(digest(req.headers.authorization||'')),Buffer.from(digest('Bearer '+process.env.GAME_SECRET))))fail('Unauthorized',401);await record(b);return {}}
 if(path==='guest'){
  if(me?.email)return {};
  const nick=name(b.nickname);
  if(guest&&!guest.result){
   guest.nickname=nick;
   return {};
  }
  if(guest)forgetGuest(guest);
  const raw=randomBytes(32).toString('hex'),g={id:randomUUID(),nickname:nick,key:digest(raw),expires:now+ttl};
  guestSessions.set(g.key,g);guestPlayers.set(g.id,g);
  res.setHeader('Set-Cookie','lumora='+raw+'; HttpOnly; SameSite=Lax; Path=/'+(prod?'; Secure':''));return {};
 }
 if(path==='logout'){if(guest)forgetGuest(guest);await query('DELETE FROM sessions WHERE token=?',digest(token));res.setHeader('Set-Cookie','lumora=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');return {}}
 if(path==='simulate'&&demo&&me){await record({matchId:randomUUID(),playerId:me.id,world:'demo',room:String(b.room||''),points:2450,placement:1});return {}}
 if(!['register','login'].includes(path))fail('Unavailable',404);
 if(me?.email)fail('Already signed in');
 const ip=process.env.INTEGRATED==='1'?req.headers['x-client-ip']||req.socket.remoteAddress:req.socket.remoteAddress;
 for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
 const count=attempts.get(ip)||{until:now+60000,n:0};attempts.set(ip,count);if(++count.n>12)fail('Try again in a minute',429);
 const email=String(b.email||'').trim().toLowerCase(),pw=b.password;
 if(!/^\S+@\S+\.\S+$/.test(email)||email.length>254||typeof pw!=='string'||pw.length>128||!pw.length)fail('Check your email and password');
 const [account]=await query('SELECT * FROM accounts WHERE email=?',email);
 let id;
 if(path==='register'){
  if(account||pw.length<8)fail('Use an available email and a password of at least 8 characters');
  id=me?.id||randomUUID();const nick=name(b.nickname);
  if(stored)await query('UPDATE players SET nickname=? WHERE id=?',nick,id);else await query('INSERT INTO players VALUES(?,?,?)',id,nick,now);
  const salt=randomBytes(16).toString('hex');await query('INSERT INTO accounts VALUES(?,?,?,?)',id,email,salt+':'+scryptSync(pw,salt,64).toString('hex'),now);
 }else{
  const [salt,hash]=(account?.password_hash||'absent:').split(':');const candidate=scryptSync(pw,salt,64);
  if(!account||!timingSafeEqual(candidate,Buffer.from(hash,'hex')))fail('Incorrect email or password',401);
  id=account.player;
  if(stored){await query('INSERT INTO results SELECT ?,g.game,g.points,g.placement,g.finished FROM results g WHERE g.player=? AND NOT EXISTS (SELECT 1 FROM results a WHERE a.player=? AND a.game=g.game)',id,me.id,id);await query('DELETE FROM players WHERE id=?',me.id)}
 }
 if(guest?.result){
  const r=guest.result;
  if(!(await query('SELECT id FROM matches WHERE id=?',r.matchId)).length)await query('INSERT INTO matches VALUES(?,?,?,?,?)',r.matchId,r.world,r.room,r.started??r.finished,r.finished);
  if(!(await query('SELECT player FROM results WHERE game=? AND player=?',r.matchId,id)).length)await query('INSERT INTO results VALUES(?,?,?,?,?)',id,r.matchId,r.points,r.placement,r.finished);
 }
 await session(id,true);if(guest)res.once('finish',()=>forgetGuest(guest));return {};
}
// One connection, one transaction at a time for the standalone MVP.
let queue=Promise.resolve();
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),path=url.pathname;
  if(!path.startsWith('/api/')){
   const file=path==='/'?'index.html':path.slice(1);
   if(!/^(index\.html|app\.js|style\.css|art\/[a-f0-9]+\.svg)$/.test(file))fail('Missing',404);
   res.setHeader('Content-Type',({'html':'text/html','js':'text/javascript','css':'text/css','svg':'image/svg+xml'})[file.split('.').pop()]);return res.end(await readFile('public/'+file));
  }
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
  let b={};if(req.method==='POST'){if(req.headers['content-type']!=='application/json')fail('Expected JSON',415);
   let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>8192)fail('Too large',413);chunks.push(chunk)}try{b=JSON.parse(Buffer.concat(chunks).toString());if(!b||typeof b!=='object')throw Error()}catch{fail('Invalid JSON')}
  }else if(req.method!=='GET')fail('Method unavailable',405);
  const task=queue.then(async()=>{await query(mysql?'START TRANSACTION':'BEGIN IMMEDIATE');try{const data=await api(req,res,path.slice(5),url,b);await query('COMMIT');return data}catch(e){await query('ROLLBACK');throw e}});
  queue=task.catch(()=>{});res.end(JSON.stringify(await task));
 }catch(e){if(!e.status)console.error(e.message);res.removeHeader('Set-Cookie');res.statusCode=e.status||500;res.end(JSON.stringify({error:e.status?e.message:'Request failed'}))}
});
if(demo&&!(await query('SELECT id FROM players LIMIT 1')).length){
 for(const [i,nick] of ['Selene','Orion','Vesper','Lyra','Nova','Aster','Iris','Rune','Sol','Echo'].entries()){
  const id=randomUUID();await query('INSERT INTO players VALUES(?,?,?)',id,nick,Date.now());await query('INSERT INTO accounts VALUES(?,?,?,?)',id,nick+'@seed.invalid','disabled:'+randomBytes(64).toString('hex'),Date.now());await record({playerId:id,matchId:randomUUID(),room:'demo',world:'demo',points:3200-180*i,placement:i+1})
 }
}
server.listen(Number(process.env.PORT??4310),process.env.HOST||'127.0.0.1',()=>console.log('Portal listening on '+server.address().port));
