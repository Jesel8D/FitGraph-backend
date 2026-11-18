import 'dotenv/config';
function required(name) { if (!process.env[name]) throw new Error(`Falta variable ${name}`); return process.env[name]; }
function number(name, fallback, min, max) { const n = Number(process.env[name] ?? fallback); if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Variable inválida: ${name}`); return n; }
export function config() {
  return {
    port: number('PORT', 3000, 1, 65535), maxRetries: number('MAX_RETRIES', 3, 1, 20), retryInterval: number('RETRY_INTERVAL_MS', 10000, 1000, 3600000),
    pg: {host: required('PGHOST'), port: number('PGPORT', 55432, 1, 65535), database: required('PGDATABASE'), user: required('PGUSER'), password: required('PGPASSWORD'), connectionTimeoutMillis: 3000},
    mongo: {host: required('MONGO_HOST'), port: number('MONGO_PORT', 57017, 1, 65535), user: required('MONGO_USER'), password: required('MONGO_PASSWORD'), database: required('MONGO_DB'), authSource: required('MONGO_AUTH_SOURCE')},
    neo: {uri: required('NEO4J_URI'), user: required('NEO4J_USER'), password: required('NEO4J_PASSWORD'), database: required('NEO4J_DATABASE')}
  };
}
