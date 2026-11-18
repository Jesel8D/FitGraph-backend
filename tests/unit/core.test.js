import test from 'node:test';
import assert from 'node:assert/strict';
import {detail,sessionInput,updateInput} from '../../src/validators.js';
import {fingerprint} from '../../src/services/identity.js';
import {mongoRepository} from '../../src/repositories/mongo.js';
import {errorHandler, AppError} from '../../src/errors.js';
import {apiController} from '../../src/controllers/api.js';
import {coordinator} from '../../src/services/coordinator.js';
import {graphRepository} from '../../src/repositories/graph.js';
const bitacora={ejercicios:[{id_ejercicio_grafo:'EX-01',series:[{numero:1,repeticiones:10,carga_kg:20,rir:2}]}]};
test('valida estructura, datos numéricos, fecha y campos extra',()=>{
 assert.deepEqual(detail(bitacora),bitacora);
 assert.throws(()=>detail({ejercicios:[{id_ejercicio_grafo:'EX-01',series:[{numero:1,repeticiones:1,carga_kg:0,rir:-1}]}]}),/rir/);
 assert.throws(()=>detail({...bitacora,extra:true}),/campos/);
 assert.throws(()=>sessionInput({usuario_id:'mal',realizada_en:'fecha',bitacora}),/fecha/);
 assert.throws(()=>updateInput({version:0,bitacora}),/version/);
});
test('hash estable ignora orden de propiedades pero distingue contenido',()=>{
 assert.equal(fingerprint({b:1,a:2}),fingerprint({a:2,b:1}));
 assert.notEqual(fingerprint({a:1}),fingerprint({a:2}));
});
test('repositorio Mongo reintenta una escritura confirmada sin duplicar y detecta versión obsoleta',async()=>{
 let record=null, inserts=0;
 const collection={async findOne(){return record;},async insertOne(d){record={...d,_id:'fake'}; inserts++;},async replaceOne(filter,d){if(record.version!==filter.version)return {matchedCount:0};record={...d,_id:'fake'};return {matchedCount:1};}};
 const repo=mongoRepository({},collection), document={sesion_id:'a',version:1,...bitacora};
 await repo.apply({document},'crear_bitacora'); await repo.apply({document},'crear_bitacora'); assert.equal(inserts,1);
 await repo.apply({document:{...document,version:2},expectedVersion:1},'actualizar_bitacora');
 await assert.rejects(repo.apply({document:{...document,version:3},expectedVersion:1},'actualizar_bitacora'),/obsoleta/);
});
test('middleware de errores no expone el error interno',()=>{
 let status,body; const res={headersSent:false,status(n){status=n;return this;},json(x){body=x;return this;}};
 errorHandler(new Error('clave privada'),{},res,()=>{}); assert.equal(status,503); assert(!JSON.stringify(body).includes('clave privada'));
 errorHandler(new AppError(409,'CONFLICTO','versión'),{},res,()=>{}); assert.equal(status,409); assert.equal(body.error.codigo,'CONFLICTO');
});
test('controlador health diferencia un motor caído',async()=>{
 const ok={health:async()=>{}}, bad={health:async()=>{throw Error('down');}}; const a=apiController({sql:ok,documents:bad,graph:ok}); let status,body;
 await a.health({}, {status(n){status=n;return this;},json(x){body=x;}}); assert.equal(status,503); assert.equal(body.motores.mongodb,'no_disponible'); assert.equal(body.motores.neo4j,'disponible');
});
test('listado de rutinas incluye propietario sin cambiar la rutina',async()=>{
 let query='';
 const graph=graphRepository({session(){return {async executeRead(fn){return fn({async run(q){query=q;return {records:[{toObject:()=>({rutina:{id_rutina:'R001'},propietario_id:'U001'})}]};}});},async close(){}};}},'neo4j');
 const [row]=await graph.routines(); assert.equal(row.rutina.id_rutina,'R001'); assert.equal(row.propietario_id,'U001'); assert.match(query,/POSEE_RUTINA/);
});
test('coordinador conserva pendiente y agota reintentos ante fallos de Mongo',async()=>{
 const op={id:'op',sesion_id:'sesion',estado:'pendiente',intentos:0,tipo:'crear_bitacora',payload:{}}; let session='pendiente';
 const client={async query(q,p){
  if(q.startsWith('SELECT * FROM operaciones'))return {rows:[{...op}]};
  if(q.startsWith('SELECT estado FROM sesiones'))return {rows:[{estado:session}]};
  if(q.startsWith('UPDATE operaciones') && q.includes('intentos=intentos+1')){op.estado=p[1];op.intentos++;op.error_codigo=p[2];}
  if(q.startsWith('UPDATE sesiones') && q.includes("estado='error'"))session='error';
  return {rows:[]};},release(){}};
 const sql={pool:{async connect(){return client;}},async operation(){return {...op};}};
 const service=coordinator({sql,documents:{async apply(){throw Error('offline');}},graph:{},maxRetries:2});
 assert.equal((await service.process('op')).estado,'pendiente'); assert.equal(op.intentos,1);
 assert.equal((await service.process('op')).estado,'error'); assert.equal(op.intentos,2); assert.equal(session,'error');
});
