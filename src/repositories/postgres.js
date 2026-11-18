import {randomUUID} from 'node:crypto';
import {missing} from '../errors.js';
export function postgresRepository(pool) {
  return {
    pool,
    async health() { await pool.query('SELECT 1'); },
    async user(id) { const {rows} = await pool.query('SELECT id,alias,id_usuario_grafo,activo,creado_en FROM usuarios WHERE id=$1',[id]); if (!rows[0]) throw missing('Usuario no encontrado'); return rows[0]; },
    async users() { return (await pool.query('SELECT id,alias,id_usuario_grafo,activo,creado_en FROM usuarios ORDER BY creado_en LIMIT 100')).rows; },
    async createUser(data) { const {rows}=await pool.query('INSERT INTO usuarios(id,alias,id_usuario_grafo) VALUES($1,$2,$3) RETURNING id,alias,id_usuario_grafo,activo,creado_en',[randomUUID(),data.alias,data.id_usuario_grafo]); return rows[0]; },
    async session(id) { const {rows}=await pool.query('SELECT s.*, u.alias, u.id_usuario_grafo, u.activo AS usuario_activo FROM sesiones_realizadas s JOIN usuarios u ON u.id=s.usuario_id WHERE s.id=$1',[id]); if(!rows[0]) throw missing('Sesión realizada no encontrada'); return rows[0]; },
    async sessions() { return (await pool.query('SELECT id,usuario_id,id_sesion_planificada_grafo,realizada_en,estado FROM sesiones_realizadas ORDER BY creado_en DESC LIMIT 100')).rows; },
    async operation(id) { const {rows}=await pool.query('SELECT id,sesion_id,tipo,estado,intentos,error_codigo,creado_en,actualizado_en FROM operaciones_persistencia WHERE id=$1',[id]); if(!rows[0]) throw missing('Operación no encontrada'); return rows[0]; },
    async pending() { return (await pool.query("SELECT id,sesion_id,tipo,estado,intentos,error_codigo,creado_en,actualizado_en FROM operaciones_persistencia WHERE estado IN ('pendiente','error') ORDER BY creado_en LIMIT 100")).rows; }
  };
}
