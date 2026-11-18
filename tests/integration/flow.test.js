import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {config} from '../../src/config.js';
import {connections} from '../../src/db.js';
import {createApp} from '../../src/app.js';

const seedUser='11111111-1111-4111-8111-111111111111';
const orphanIds=['6afd5287-392a-41c1-83a8-f7d56afd5287','6afd52dd-5599-4187-83fa-bc9c6afd52dd'];
const detail={observaciones:'PRUEBA API 2B ficticia',ejercicios:[{id_ejercicio_grafo:'EX-01',series:[{numero:1,repeticiones:10,carga_kg:20.5,rir:2}]}]};
const body={usuario_id:seedUser,sesion_planificada_grafo_id:'S001',realizada_en:'2026-11-18T12:00:00Z',bitacora:detail};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

test('integración real API con tres motores y recuperación', {timeout:120000}, async t=>{
 const cfg=config(); cfg.retryInterval=60000;
 assert.equal(cfg.pg.host,'127.0.0.1'); assert.equal(cfg.pg.port,55432); assert.equal(cfg.pg.database,'fitgraph');
 assert.equal(cfg.mongo.host,'127.0.0.1'); assert.equal(cfg.mongo.port,57017); assert.equal(cfg.mongo.database,'fitgraph');
 assert.equal(cfg.neo.uri,'bolt://127.0.0.1:57687'); assert.equal(cfg.neo.database,'neo4j');
 for(const [name,port,hostPort] of [['postgres','5432/tcp','55432'],['mongodb','27017/tcp','57017'],['neo4j','7687/tcp','57687']]) {
  const inspected=JSON.parse(execFileSync('docker',['inspect',`fitgraph3-local-${name}-1`],{encoding:'utf8'}))[0];
  assert.equal(inspected.Config.Labels['com.docker.compose.project'],'fitgraph3-local');
  assert(inspected.State.Running); assert(inspected.NetworkSettings.Ports[port].some(p=>p.HostIp==='127.0.0.1' && p.HostPort===hostPort));
 }
 let db,server,base,stopRecovery=()=>{}, mongoStopped=false, child;
 async function start() { db=connections(cfg); const built=createApp(db,cfg); server=await new Promise(resolve=>{const s=built.app.listen(0,'127.0.0.1',()=>resolve(s));}); base=`http://127.0.0.1:${server.address().port}`; return built; }
 async function close() { stopRecovery(); if(server) await new Promise(resolve=>server.close(resolve)); if(db) await db.close(); server=null; db=null; }
 async function request(method,path,data,key) { const r=await fetch(base+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(data?{body:JSON.stringify(data)}:{})}); return {status:r.status,body:await r.json()}; }
 const container='fitgraph3-local-mongodb-1';
 try {
  let built=await start(); let sessionId;
  await t.test('salud, catálogo, usuarios y validación',async()=>{
   let r=await request('GET','/health'); assert.equal(r.status,200); assert.deepEqual(r.body.motores,{postgresql:'disponible',mongodb:'disponible',neo4j:'disponible'});
   r=await request('GET','/ejercicios/EX-01'); assert.equal(r.status,200); assert.equal(r.body.ejercicio.id_ejercicio,'EX-01');
   r=await request('GET','/rutinas/R001'); assert.equal(r.status,200); assert.equal(r.body.rutina.id_rutina,'R001');
   r=await request('GET','/rutinas'); assert.equal(r.status,200); assert(r.body.rutinas.some(x=>x.rutina.id_rutina==='R001' && x.propietario_id==='U001'));
   for(const path of ['/usuarios','/ejercicios','/rutinas','/sesiones-realizadas','/operaciones']) assert.equal((await request('GET',path)).status,200);
   r=await request('GET','/usuarios/'+seedUser); assert.equal(r.status,200); assert.equal(r.body.id_usuario_grafo,'U001');
   r=await request('POST','/usuarios',{alias:'PRUEBA API 2B '+randomUUID()}); assert.equal(r.status,201); const testUser=r.body.id; assert.equal((await request('GET','/usuarios/'+testUser)).status,200);
   r=await request('PUT','/usuarios/'+testUser,{alias:'PRUEBA API 2B actualizado',id_usuario_grafo:null}); assert.equal(r.status,200); assert.equal(r.body.alias,'PRUEBA API 2B actualizado');
   r=await request('POST','/sesiones-realizadas',{...body,bitacora:{ejercicios:[]}},randomUUID()); assert.equal(r.status,400);
   r=await request('POST','/sesiones-realizadas',{...body,sesion_planificada_grafo_id:'NO-EXISTE'},randomUUID()); assert.equal(r.status,404);
  });
  await t.test('creación integrada e idempotencia concurrente',async()=>{
   const key=randomUUID(); const [a,b]=await Promise.all([request('POST','/sesiones-realizadas',body,key),request('POST','/sesiones-realizadas',body,key)]);
   assert.equal(a.status,201,JSON.stringify(a.body)); assert.equal(b.status,201,JSON.stringify(b.body)); assert.equal(a.body.sesion.id,b.body.sesion.id); sessionId=a.body.sesion.id;
   assert.equal(a.body.sesion.estado,'completada'); assert.equal(a.body.bitacora.version,1);
   const r=await request('GET','/sesiones-realizadas/'+sessionId); assert.equal(r.status,200); assert.equal(r.body.sesion.id_usuario_grafo,'U001'); assert.equal(r.body.planificacion.sesion.id_sesion,'S001'); assert.equal(r.body.bitacora.ejercicios[0].id_ejercicio_grafo,'EX-01'); assert.equal(r.body.conocimiento[0].ejercicio.id_ejercicio,'EX-01');
   assert.equal((await request('POST','/sesiones-realizadas',{...body,realizada_en:'2026-11-19T12:00:00Z'},key)).status,409);
   console.log('PRUEBA_FICTICIA_SESION='+sessionId);
  });
  await t.test('edición con versión y detección de huérfanos',async()=>{
   const update={version:1,bitacora:{...detail,observaciones:'PRUEBA API 2B editada'}}; const key=randomUUID();
   let r=await request('PUT',`/sesiones-realizadas/${sessionId}/bitacora`,update,key); assert.equal(r.status,200,JSON.stringify(r.body)); assert.equal(r.body.bitacora.version,2);
   r=await request('GET',`/sesiones-realizadas/${sessionId}/bitacora`); assert.equal(r.status,200); assert.equal(r.body.version,2);
   r=await request('PUT',`/sesiones-realizadas/${sessionId}/bitacora`,update,key); assert.equal(r.status,200); assert.equal(r.body.bitacora.version,2);
   r=await request('PUT',`/sesiones-realizadas/${sessionId}/bitacora`,update,randomUUID()); assert.equal(r.status,409);
   r=await request('GET','/conciliacion'); assert.equal(r.status,200); for(const id of orphanIds) assert(r.body.documentos_sin_sesion.includes(id)); assert(r.body.sesiones_pendientes_sin_operacion.includes('22222222-2222-4222-8222-222222222222'));
  });
  await t.test('Mongo aplicado y confirmación SQL fallida: reintento sin duplicar',async()=>{
   let inject=true; const pool=db.sql;
   const proxy={query:(...args)=>pool.query(...args),connect:async()=>{const c=await pool.connect();return {query:(...args)=>{if(inject && String(args[0]).startsWith("UPDATE operaciones_persistencia SET estado='completada'")){inject=false; return c.query('SELECT 1/0');}return c.query(...args);},release:()=>c.release()};}};
   const injected=createApp({...db,sql:proxy},cfg); const temporary=await new Promise(resolve=>{const s=injected.app.listen(0,'127.0.0.1',()=>resolve(s));});
   try {
    const reply=await fetch(`http://127.0.0.1:${temporary.address().port}/sesiones-realizadas`,{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(body)});
    const data=await reply.json(); assert.equal(reply.status,503,JSON.stringify(data)); assert.equal(data.error.codigo,'OPERACION_INCIERTA');
    const saved=await db.collection.findOne({sesion_id:data.sesion_id}); assert(saved); const before=await request('GET','/operaciones/'+data.operacion_id); assert.equal(before.body.estado,'pendiente');
    const retry=await request('POST','/operaciones/'+data.operacion_id+'/reintentar'); assert.equal(retry.status,200,JSON.stringify(retry.body)); assert.equal(retry.body.sesion.estado,'completada'); assert.equal(await db.collection.countDocuments({sesion_id:data.sesion_id}),1);
    console.log('PRUEBA_FALLO_SQL_SESION='+data.sesion_id+' OPERACION='+data.operacion_id);
   } finally {await new Promise(resolve=>temporary.close(resolve));}
  });
  await t.test('fallo Mongo real, operación durable y recuperación tras reiniciar backend',async()=>{
   const inspected=JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}))[0]; assert.equal(inspected.Config.Labels['com.docker.compose.project'],'fitgraph3-local');
   try {
    execFileSync('docker',['stop','--time','2',container],{stdio:'pipe'}); mongoStopped=true;
    let r=await request('GET','/health'); assert.equal(r.status,503); assert.equal(r.body.motores.mongodb,'no_disponible'); assert.equal(r.body.motores.postgresql,'disponible');
    r=await request('POST','/sesiones-realizadas',body,randomUUID()); assert.equal(r.status,503,JSON.stringify(r.body)); assert.equal(r.body.estado,'pendiente'); const operationId=r.body.operacion_id, session=r.body.sesion_id;
    const op=await request('GET','/operaciones/'+operationId); assert.equal(op.status,200); assert.equal(op.body.estado,'pendiente'); assert.equal(op.body.intentos,1);
    await close(); execFileSync('docker',['start',container],{stdio:'pipe'}); mongoStopped=false;
    built=await start();
    let ready=false; for(let i=0;i<20;i++){ const health=await request('GET','/health'); if(health.status===200){ready=true;break;} await wait(1000); } assert(ready,'Mongo no volvió a estar disponible');
    await close();
    const socket=createServer(); await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve)); const port=socket.address().port; await new Promise(resolve=>socket.close(resolve));
    child=spawn(process.execPath,['src/server.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),RETRY_INTERVAL_MS:'1000'},stdio:'ignore'}); base=`http://127.0.0.1:${port}`;
    let final; for(let i=0;i<35;i++){ try {final=await request('GET','/operaciones/'+operationId); if(final.body.estado==='completada') break;} catch {} await wait(1000); }
    assert.equal(final.body.estado,'completada',JSON.stringify(final.body)); assert.equal(final.body.intentos,2);
    const view=await request('GET','/sesiones-realizadas/'+session); assert.equal(view.status,200); assert.equal(view.body.sesion.estado,'completada'); assert.equal(view.body.bitacora.sesion_id,session);
    console.log('PRUEBA_RECUPERACION_SESION='+session+' OPERACION='+operationId);
   } finally { if(mongoStopped){execFileSync('docker',['start',container],{stdio:'pipe'});mongoStopped=false;} }
  });
 } finally { if(mongoStopped) execFileSync('docker',['start',container],{stdio:'pipe'}); if(child && child.exitCode===null) {child.kill(); await new Promise(resolve=>child.once('exit',resolve));} await close(); }
});
