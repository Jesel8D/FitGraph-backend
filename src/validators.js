import {bad} from './errors.js';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function uuidValue(v, name = 'id') { if (typeof v !== 'string' || !uuid.test(v)) throw bad(`${name} debe ser un UUID minúsculo`); return v; }
function obj(v, name, fields) { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !fields.includes(k))) throw bad(`${name} contiene campos inválidos`); return v; }
function str(v, name, max = 100) { if (typeof v !== 'string' || !v.trim() || v.length > max) throw bad(`${name} inválido`); return v.trim(); }
function num(v, name, min, max, integer = false) { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) throw bad(`${name} inválido`); return v; }
export function graphId(v, name = 'id de grafo') { return str(v, name); }
export function keyValue(v) { return str(v, 'Idempotency-Key', 200); }
export function userInput(v) { obj(v, 'usuario', ['alias','id_usuario_grafo']); return {alias: str(v.alias, 'alias', 80), id_usuario_grafo: v.id_usuario_grafo == null ? null : graphId(v.id_usuario_grafo)}; }
export function detail(v) {
  obj(v, 'bitácora', ['ejercicios','observaciones']);
  if (!Array.isArray(v.ejercicios) || !v.ejercicios.length || v.ejercicios.length > 100) throw bad('ejercicios debe contener entre 1 y 100 elementos');
  const exercises = v.ejercicios.map(e => {
    obj(e, 'ejercicio', ['id_ejercicio_grafo','series']);
    if (!Array.isArray(e.series) || !e.series.length || e.series.length > 100) throw bad('series debe contener entre 1 y 100 elementos');
    const series = e.series.map(s => { obj(s, 'serie', ['numero','repeticiones','carga_kg','rir']); return {numero:num(s.numero,'numero',1,2147483647,true),repeticiones:num(s.repeticiones,'repeticiones',1,2147483647,true),carga_kg:num(s.carga_kg,'carga_kg',0,100000),rir:num(s.rir,'rir',0,10)}; });
    if (new Set(series.map(s => s.numero)).size !== series.length) throw bad('números de serie duplicados');
    return {id_ejercicio_grafo:graphId(e.id_ejercicio_grafo),series};
  });
  const result = {ejercicios: exercises};
  if (v.observaciones !== undefined) { if (typeof v.observaciones !== 'string' || v.observaciones.length > 2000) throw bad('observaciones inválidas'); result.observaciones = v.observaciones; }
  return result;
}
export function sessionInput(v) {
  obj(v, 'sesión', ['usuario_id','sesion_planificada_grafo_id','realizada_en','bitacora']);
  const date = v.realizada_en;
  if (typeof date !== 'string' || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(date) || !Number.isFinite(Date.parse(date))) throw bad('realizada_en requiere fecha ISO con zona horaria');
  return {usuario_id:uuidValue(v.usuario_id,'usuario_id'),sesion_planificada_grafo_id:v.sesion_planificada_grafo_id == null ? null : graphId(v.sesion_planificada_grafo_id),realizada_en:new Date(date).toISOString(),bitacora:detail(v.bitacora)};
}
export function updateInput(v) { obj(v, 'actualización', ['version','bitacora']); return {version:num(v.version,'version',1,2147483646,true),bitacora:detail(v.bitacora)}; }
