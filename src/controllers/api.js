import {conflict, missing} from '../errors.js';
import {uuidValue,graphId,keyValue,sessionInput,updateInput,userInput} from '../validators.js';
export function apiController({sql,documents,graph,coordinator}) {
  return {
    async health(req,res) {
      const names=['postgresql','mongodb','neo4j']; const checks=await Promise.allSettled([sql.health(),documents.health(),graph.health()]);
      const motores=Object.fromEntries(names.map((n,i)=>[n,checks[i].status==='fulfilled'?'disponible':'no_disponible']));
      res.status(checks.every(c=>c.status==='fulfilled')?200:503).json({motores});
    },
    async users(req,res) { res.json({usuarios:await sql.users()}); },
    async user(req,res) { res.json(await sql.user(uuidValue(req.params.id))); },
    async createUser(req,res) { const data=userInput(req.body); if(data.id_usuario_grafo) await graph.validateUser(data.id_usuario_grafo); res.status(201).json(await sql.createUser(data)); },
    async updateUser(req,res) { const id=uuidValue(req.params.id), data=userInput(req.body); const current=await sql.user(id); if(data.id_usuario_grafo!==current.id_usuario_grafo) throw conflict('El mapeo de grafo no se cambia mediante esta ruta'); const {rows}=await sql.pool.query('UPDATE usuarios SET alias=$2 WHERE id=$1 AND activo=true RETURNING id,alias,id_usuario_grafo,activo,creado_en',[id,data.alias]); if(!rows[0]) throw conflict('Usuario inactivo'); res.json(rows[0]); },
    async exercises(req,res) { res.json({ejercicios:await graph.exercises()}); },
    async exercise(req,res) { res.json(await graph.exercise(graphId(req.params.id))); },
    async routines(req,res) { res.json({rutinas:await graph.routines()}); },
    async routine(req,res) { res.json(await graph.routine(graphId(req.params.id))); },
    async sessions(req,res) { res.json({sesiones:await sql.sessions()}); },
    async create(req,res) { const input=sessionInput(req.body); const op=await coordinator.enqueueCreate(keyValue(req.get('Idempotency-Key')),input); const r=await coordinator.result(op,201); res.status(r.status).json(r.body); },
    async getSession(req,res) {
      const id=uuidValue(req.params.id), sesion=await sql.session(id), bitacora=await documents.get(id);
      const planificacion=sesion.id_sesion_planificada_grafo ? await graph.planned(sesion.id_sesion_planificada_grafo) : null;
      const conocimiento=bitacora ? await Promise.all([...new Set(bitacora.ejercicios.map(e=>e.id_ejercicio_grafo))].map(id=>graph.exercise(id))) : [];
      res.json({sesion,bitacora,planificacion,conocimiento,advertencias:bitacora?[]:['BITACORA_AUSENTE']});
    },
    async getLog(req,res) { const id=uuidValue(req.params.id); await sql.session(id); const d=await documents.get(id); if(!d) throw missing('Bitácora no encontrada'); res.json(d); },
    async updateLog(req,res) { const id=uuidValue(req.params.id), input=updateInput(req.body), op=await coordinator.enqueueUpdate(keyValue(req.get('Idempotency-Key')),id,input); const r=await coordinator.result(op,200); res.status(r.status).json(r.body); },
    async operations(req,res) { res.json({operaciones:await sql.pending()}); },
    async operation(req,res) { res.json(await sql.operation(uuidValue(req.params.id))); },
    async retry(req,res) { const id=uuidValue(req.params.id), op=await sql.operation(id); if(op.estado==='error') throw conflict('La operación agotó reintentos o requiere intervención'); const r=await coordinator.result({id},200); res.status(r.status).json(r.body); },
    async reconcile(req,res) {
      const ids=await documents.ids(); const {rows}=await sql.pool.query('SELECT id,estado FROM sesiones_realizadas WHERE id = ANY($1::uuid[])',[ids]); const known=new Set(rows.map(r=>r.id));
      const {rows:completed}=await sql.pool.query("SELECT id FROM sesiones_realizadas WHERE estado='completada' ORDER BY creado_en LIMIT 100");
      const {rows:untracked}=await sql.pool.query("SELECT s.id FROM sesiones_realizadas s WHERE s.estado='pendiente' AND NOT EXISTS (SELECT 1 FROM operaciones_persistencia o WHERE o.sesion_id=s.id AND o.estado='pendiente') ORDER BY s.creado_en LIMIT 100");
      const available=new Set(await documents.present(completed.map(r=>r.id))); res.json({documentos_sin_sesion:ids.filter(id=>!known.has(id)), sesiones_completadas_sin_documento:completed.filter(r=>!available.has(r.id)).map(r=>r.id), sesiones_pendientes_sin_operacion:untracked.map(r=>r.id), operaciones:await sql.pending(), limites:{documentos:1000,sesiones:100}});
    }
  };
}
