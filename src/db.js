import pg from 'pg';
import {MongoClient} from 'mongodb';
import neo4j from 'neo4j-driver';
export function connections(cfg) {
  const sql = new pg.Pool({...cfg.pg, max: 10, idleTimeoutMillis: 10000});
  sql.on('error', () => {});
  const uri = `mongodb://${encodeURIComponent(cfg.mongo.user)}:${encodeURIComponent(cfg.mongo.password)}@${cfg.mongo.host}:${cfg.mongo.port}/?authSource=${encodeURIComponent(cfg.mongo.authSource)}`;
  const mongo = new MongoClient(uri, {serverSelectionTimeoutMS: 3000, connectTimeoutMS: 3000, socketTimeoutMS: 5000});
  const graph = neo4j.driver(cfg.neo.uri, neo4j.auth.basic(cfg.neo.user, cfg.neo.password), {disableLosslessIntegers: true, connectionTimeout: 3000, maxTransactionRetryTime: 0});
  return {sql, mongo, graph, collection: mongo.db(cfg.mongo.database).collection('bitacoras'), graphDb: cfg.neo.database,
    async close() { await Promise.allSettled([sql.end(), mongo.close(), graph.close()]); }};
}
