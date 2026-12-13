import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
test('guest claim, duplicate prevention, login claim, production isolation and persistence',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumora-test-'));let child,base,cookie='';
 async function start(prod=false){
  child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',DB_FILE:join(dir,'test.sqlite'),GAME_SECRET:'test-only',MYSQL_URL:process.env.TEST_MYSQL_URL||'',SIMULATOR:'1',NODE_ENV:prod?'production':'test'},stdio:['ignore','pipe','inherit']});
  const [line]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Startup failed')})]);base='http://127.0.0.1:'+String(line).trim().split(' ').pop();
 }
 async function stop(){if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}child=null}
 async function call(path,body,extra={}){const r=await fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json',...extra},body:body?JSON.stringify(body):undefined});if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return [r.status,await r.json()]}
 try{await start();assert.equal((await fetch(base)).status,200);
  await call('guest',{nickname:'Tester'});const me=(await call('me'))[1],playerId=me.player.id;
  const [body,sig]=me.gameToken.split('.');assert.equal(sig,createHmac('sha256','test-only').update(body).digest('base64url'));
  const claim=JSON.parse(Buffer.from(body,'base64url'));assert.equal(claim.id,playerId);assert.equal(claim.nickname,'Tester');assert.ok(claim.exp>Date.now());
  const result={playerId,matchId:'round',room:'test',world:'test',points:6000,placement:2};
  assert.equal((await call('finish',result))[0],401);
  for(let i=0;i<2;i++)assert.equal((await call('finish',result,{authorization:'Bearer test-only'}))[0],200);
  assert.equal((await call('result'))[1].weekly,1);assert.equal((await call('leaderboard'))[1].some(x=>x.id===playerId),false);
  const credentials={email:'test@example.com',password:'example-pass'};
  assert.equal((await call('register',{...credentials,nickname:'Tester'}))[0],200);
  for(const period of ['weekly','monthly','all-time'])assert.equal((await call('leaderboard?period='+period))[1][0].id,playerId);
  await call('logout',{});await call('guest',{nickname:'Returning'});assert.equal((await call('simulate',{}))[0],200);
  assert.equal((await call('login',credentials))[0],200);assert.equal((await call('result'))[1].points,2450);
  await stop();await start(true);assert.equal((await call('me'))[1].player.id,playerId);assert.equal((await call('result'))[1].points,2450);assert.equal((await call('simulate',{}))[0],404);
  await call('logout',{});
  await call('guest',{nickname:'Tie'});
  const second=(await call('me'))[1].player.id;
  await call('guest',{nickname:'Tie'});
  assert.equal((await call('me'))[1].player.id,second);
  await call('finish',{...result,playerId:second},{authorization:'Bearer test-only'});
  assert.equal((await call('result'))[1].weekly,1);
  assert.equal((await call('register',{...credentials,email:'tie@example.invalid',nickname:'Tie'}))[0],200);
  for(const period of ['weekly','monthly','all-time']){
   const rows=(await call('leaderboard?period='+period))[1];
   assert.deepEqual(rows.slice(0,3).map(row=>row.rank),[1,1,3]);
   assert.deepEqual(rows.slice(0,2).map(row=>row.points),[6000,6000]);
  }
 }finally{await stop();await rm(dir,{recursive:true,force:true})}
});
