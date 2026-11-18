import {missing, conflict} from '../errors.js';
export function graphRepository(driver, database) {
  async function query(cypher, params = {}) { const session = driver.session({database}); try { const r = await session.executeRead(tx => tx.run(cypher, params)); return r.records.map(x => x.toObject()); } finally { await session.close(); } }
  return {
    async health() { await driver.verifyConnectivity(); },
    async exercises() { return query('MATCH (e:Ejercicio) RETURN properties(e) AS ejercicio ORDER BY e.nombre'); },
    async exercise(id) { const [r] = await query(`MATCH (e:Ejercicio {id_ejercicio:$id}) OPTIONAL MATCH (e)-[r]->(n) RETURN properties(e) AS ejercicio, collect({tipo:type(r), destino:properties(n), etiquetas:labels(n)}) AS relaciones`,{id}); if (!r) throw missing('Ejercicio no encontrado'); r.relaciones = r.relaciones.filter(x => x.tipo); return r; },
    async routines() { return query('MATCH (r:Rutina) OPTIONAL MATCH (u:Usuario)-[:POSEE_RUTINA]->(r) RETURN properties(r) AS rutina, u.id_usuario AS propietario_id ORDER BY r.id_rutina'); },
    async routine(id) { const [r] = await query(`MATCH (r:Rutina {id_rutina:$id}) OPTIONAL MATCH (r)-[:CONTIENE_SESION]->(s:Sesion) OPTIONAL MATCH (s)-[:PROGRAMA]->(p:EjercicioProgramado)-[:REFERENCIA]->(e:Ejercicio) RETURN properties(r) AS rutina, collect({sesion:properties(s), programacion:properties(p), ejercicio:properties(e)}) AS planificacion`,{id}); if (!r) throw missing('Rutina no encontrada'); r.planificacion = r.planificacion.filter(x => x.sesion); return r; },
    async planned(id) { const [r] = await query(`MATCH (s:Sesion {id_sesion:$id}) OPTIONAL MATCH (s)-[:PROGRAMA]->(p:EjercicioProgramado)-[:REFERENCIA]->(e:Ejercicio) RETURN properties(s) AS sesion, collect({programacion:properties(p),ejercicio:properties(e)}) AS ejercicios`,{id}); if (!r) throw missing('Sesión planificada no encontrada'); r.ejercicios = r.ejercicios.filter(x => x.ejercicio); return r; },
    async validate(userGraphId, plannedId, ids) {
      const [r] = await query('UNWIND $ids AS id OPTIONAL MATCH (e:Ejercicio {id_ejercicio:id}) RETURN collect(DISTINCT e.id_ejercicio) AS existentes', {ids:[...new Set(ids)]});
      if (!r || r.existentes.length !== new Set(ids).size) throw missing('Uno o más ejercicios no existen en el grafo');
      if (plannedId) {
        if (!userGraphId) throw conflict('El usuario no tiene correspondencia de grafo');
        const [p] = await query('MATCH (:Usuario {id_usuario:$user})-[:POSEE_RUTINA]->(:Rutina)-[:CONTIENE_SESION]->(s:Sesion {id_sesion:$planned}) RETURN count(s) AS total',{user:userGraphId,planned:plannedId});
        if (!p || !p.total) throw missing('Sesión planificada inexistente o no pertenece al usuario');
      }
    },
    async validateUser(id) { const [r]=await query('MATCH (u:Usuario {id_usuario:$id}) RETURN count(u) AS total',{id}); if(!r.total) throw missing('Usuario de grafo no encontrado'); }
  };
}
