import {conflict} from '../errors.js';
import {stable} from '../services/identity.js';
export function mongoRepository(client, collection) {
  const content = d => { if (!d) return null; const {_id,...rest} = d; return rest; };
  return {
    async health() { await client.db('admin').command({ping:1}); },
    async get(id) { return content(await collection.findOne({sesion_id:id})); },
    async ids() { return (await collection.find({}, {projection:{_id:0,sesion_id:1}}).limit(1000).toArray()).map(d=>d.sesion_id); },
    async present(ids) { return (await collection.find({sesion_id:{$in:ids}}, {projection:{_id:0,sesion_id:1}}).toArray()).map(d=>d.sesion_id); },
    async apply(payload, type) {
      const desired = payload.document;
      const current = content(await collection.findOne({sesion_id:desired.sesion_id}));
      if (current && stable(current) === stable(desired)) return;
      if (type === 'crear_bitacora') {
        if (current) throw conflict('La bitácora existente no coincide con la operación');
        try { await collection.insertOne({...desired}); } catch (e) {
          if (e.code !== 11000) throw e;
          if (stable(content(await collection.findOne({sesion_id:desired.sesion_id}))) !== stable(desired)) throw conflict('Bitácora duplicada con contenido distinto');
        }
        return;
      }
      if (type !== 'actualizar_bitacora' || !current || current.version !== payload.expectedVersion) throw conflict('Versión de bitácora obsoleta o documento ausente');
      const r = await collection.replaceOne({sesion_id:desired.sesion_id,version:payload.expectedVersion}, {...desired});
      if (!r.matchedCount) {
        const updated = content(await collection.findOne({sesion_id:desired.sesion_id}));
        if (stable(updated) !== stable(desired)) throw conflict('Versión de bitácora obsoleta');
      }
    }
  };
}
