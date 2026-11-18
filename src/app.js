import express from 'express';
import {errorHandler} from './errors.js';
import {postgresRepository} from './repositories/postgres.js';
import {mongoRepository} from './repositories/mongo.js';
import {graphRepository} from './repositories/graph.js';
import {coordinator as makeCoordinator} from './services/coordinator.js';
import {apiController} from './controllers/api.js';
export function createApp(connections, cfg, options={}) {
  const sql=postgresRepository(connections.sql), documents=options.documents || mongoRepository(connections.mongo,connections.collection), graph=graphRepository(connections.graph,connections.graphDb);
  const coordinator=makeCoordinator({sql,documents,graph,maxRetries:cfg.maxRetries});
  const a=apiController({sql,documents,graph,coordinator}); const app=express();
  app.disable('x-powered-by'); app.use(express.json({limit:'256kb'}));
  const route=(method,path,handler)=>app[method](path,(req,res,next)=>Promise.resolve(handler(req,res)).catch(next));
  route('get','/health',a.health);
  route('get','/usuarios',a.users); route('post','/usuarios',a.createUser); route('get','/usuarios/:id',a.user); route('put','/usuarios/:id',a.updateUser);
  route('get','/ejercicios',a.exercises); route('get','/ejercicios/:id',a.exercise);
  route('get','/rutinas',a.routines); route('get','/rutinas/:id',a.routine);
  route('get','/sesiones-realizadas',a.sessions); route('post','/sesiones-realizadas',a.create); route('get','/sesiones-realizadas/:id',a.getSession);
  route('get','/sesiones-realizadas/:id/bitacora',a.getLog); route('put','/sesiones-realizadas/:id/bitacora',a.updateLog);
  route('get','/operaciones',a.operations); route('get','/operaciones/:id',a.operation); route('post','/operaciones/:id/reintentar',a.retry);
  route('get','/conciliacion',a.reconcile);
  app.use((req,res)=>res.status(404).json({error:{codigo:'RUTA_NO_ENCONTRADA',mensaje:'Ruta no encontrada'}})); app.use(errorHandler);
  return {app,coordinator};
}
export function startRecovery(coordinator, interval) {
  let busy=false;
  const tick=async()=>{ if(busy) return; busy=true; try {await coordinator.recover();} catch { /* siguiente ciclo; no registrar credenciales ni datos */ } finally {busy=false;} };
  void tick(); const timer=setInterval(tick,interval); timer.unref(); return ()=>clearInterval(timer);
}
