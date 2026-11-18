import {randomUUID} from 'node:crypto';
import {AppError, conflict, missing} from '../errors.js';
import {fingerprint} from './identity.js';
export function coordinator({sql, documents, graph, maxRetries}) {
  async function existing(client, key, hash) {
    const {rows}=await client.query('SELECT id, sesion_id, hash_solicitud FROM operaciones_persistencia WHERE clave_idempotencia=$1',[key]);
    if (!rows[0]) return null;
    if (rows[0].hash_solicitud !== hash) throw conflict('Idempotency-Key ya utilizada con otra solicitud');
    return rows[0];
  }
  async function findExisting(key, hash) { return existing(sql.pool, key, hash); }
  async function lockedKey(client, key) { await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]); }
  async function enqueueCreate(key, input) {
    const hash=fingerprint({tipo:'crear_bitacora',input});
    let prev=await findExisting(key,hash); if(prev) return prev;
    const user=await sql.user(input.usuario_id); if(!user.activo) throw conflict('Usuario inactivo');
    await graph.validate(user.id_usuario_grafo,input.sesion_planificada_grafo_id,input.bitacora.ejercicios.map(e=>e.id_ejercicio_grafo));
    const c=await sql.pool.connect();
    try {
      await c.query('BEGIN'); await lockedKey(c,key); prev=await existing(c,key,hash);
      if(prev) { await c.query('COMMIT'); return prev; }
      const locked=await c.query('SELECT activo FROM usuarios WHERE id=$1 FOR SHARE',[input.usuario_id]); if(!locked.rows[0]) throw missing('Usuario no encontrado'); if(!locked.rows[0].activo) throw conflict('Usuario inactivo');
      const sesion_id=randomUUID(), id=randomUUID();
      await c.query('INSERT INTO sesiones_realizadas(id,usuario_id,id_sesion_planificada_grafo,realizada_en,estado) VALUES($1,$2,$3,$4,$5)',[sesion_id,input.usuario_id,input.sesion_planificada_grafo_id,input.realizada_en,'pendiente']);
      const payload={document:{sesion_id,version:1,...input.bitacora}};
      await c.query('INSERT INTO operaciones_persistencia(id,sesion_id,clave_idempotencia,tipo,hash_solicitud,payload) VALUES($1,$2,$3,$4,$5,$6)',[id,sesion_id,key,'crear_bitacora',hash,payload]);
      await c.query('COMMIT'); return {id,sesion_id};
    } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async function enqueueUpdate(key, sessionId, input) {
    const hash=fingerprint({tipo:'actualizar_bitacora',sessionId,input});
    let prev=await findExisting(key,hash); if(prev) return prev;
    const s=await sql.session(sessionId);
    await graph.validate(s.id_usuario_grafo,s.id_sesion_planificada_grafo,input.bitacora.ejercicios.map(e=>e.id_ejercicio_grafo));
    const c=await sql.pool.connect();
    try {
      await c.query('BEGIN'); await lockedKey(c,key); prev=await existing(c,key,hash);
      if(prev) {await c.query('COMMIT'); return prev;}
      const {rows}=await c.query('SELECT estado FROM sesiones_realizadas WHERE id=$1 FOR UPDATE',[sessionId]); if(!rows[0]) throw missing('Sesión no encontrada');
      if(rows[0].estado !== 'completada') throw conflict('La sesión no está completada o tiene una operación pendiente');
      const current=await documents.get(sessionId); if(!current) throw conflict('Bitácora ausente'); if(current.version!==input.version) throw conflict('Versión de bitácora obsoleta');
      const id=randomUUID(), payload={document:{sesion_id:sessionId,version:input.version+1,...input.bitacora},expectedVersion:input.version};
      await c.query("UPDATE sesiones_realizadas SET estado='pendiente',actualizado_en=now() WHERE id=$1",[sessionId]);
      await c.query('INSERT INTO operaciones_persistencia(id,sesion_id,clave_idempotencia,tipo,hash_solicitud,payload) VALUES($1,$2,$3,$4,$5,$6)',[id,sessionId,key,'actualizar_bitacora',hash,payload]);
      await c.query('COMMIT'); return {id,sesion_id:sessionId};
    } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async function process(id) {
    const c=await sql.pool.connect();
    try {
      await c.query('BEGIN'); const {rows}=await c.query('SELECT * FROM operaciones_persistencia WHERE id=$1 FOR UPDATE',[id]); const op=rows[0];
      if(!op) throw missing('Operación no encontrada');
      if(op.estado !== 'pendiente') { await c.query('COMMIT'); return sql.operation(id); }
      const session=await c.query('SELECT estado FROM sesiones_realizadas WHERE id=$1 FOR UPDATE',[op.sesion_id]);
      if(!session.rows[0] || session.rows[0].estado!=='pendiente') {
        await c.query("UPDATE operaciones_persistencia SET estado='error',error_codigo='ESTADO_INCONSISTENTE',actualizado_en=now() WHERE id=$1",[id]);
        await c.query('COMMIT'); return sql.operation(id);
      }
      try {
        await documents.apply(op.payload,op.tipo);
        await c.query("UPDATE operaciones_persistencia SET estado='completada',intentos=intentos+1,error_codigo=NULL,actualizado_en=now() WHERE id=$1",[id]);
        await c.query("UPDATE sesiones_realizadas SET estado='completada',actualizado_en=now() WHERE id=$1 AND estado='pendiente'",[op.sesion_id]);
      } catch(e) {
        const terminal=e instanceof AppError && e.status===409;
        const state=terminal || op.intentos+1>=maxRetries ? 'error' : 'pendiente';
        const code=terminal ? 'CONFLICTO_DOCUMENTO' : 'MONGO_NO_DISPONIBLE';
        await c.query('UPDATE operaciones_persistencia SET estado=$2,intentos=intentos+1,error_codigo=$3,actualizado_en=now() WHERE id=$1',[id,state,code]);
        if(state==='error') await c.query("UPDATE sesiones_realizadas SET estado='error',actualizado_en=now() WHERE id=$1 AND estado='pendiente'",[op.sesion_id]);
      }
      await c.query('COMMIT'); return sql.operation(id);
    } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async function recover() {
    const {rows}=await sql.pool.query("SELECT id FROM operaciones_persistencia WHERE estado='pendiente' AND intentos < $1 ORDER BY creado_en LIMIT 50",[maxRetries]);
    for(const r of rows) await process(r.id);
    return rows.length;
  }
  async function result(op, successStatus) {
    let done;
    try { done=await process(op.id); }
    catch(e) {
      if(e instanceof AppError) throw e;
      throw new AppError(503,'OPERACION_INCIERTA','La operación quedó registrada y requiere seguimiento',{operacion_id:op.id,sesion_id:op.sesion_id});
    }
    if(done.estado!=='completada') {
      const isConflict=['CONFLICTO_DOCUMENTO','ESTADO_INCONSISTENTE'].includes(done.error_codigo);
      throw new AppError(isConflict?409:503,isConflict?'CONFLICTO_DOCUMENTO':'OPERACION_INCOMPLETA','La operación no está completada',{operacion_id:done.id,sesion_id:done.sesion_id,estado:done.estado,intentos:done.intentos});
    }
    return {status:successStatus,body:{sesion:await sql.session(done.sesion_id),bitacora:await documents.get(done.sesion_id),operacion_id:done.id}};
  }
  return {enqueueCreate,enqueueUpdate,process,recover,result};
}
