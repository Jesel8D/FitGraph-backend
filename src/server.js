import {config} from './config.js';
import {connections} from './db.js';
import {createApp,startRecovery} from './app.js';
const cfg=config(), db=connections(cfg), {app,coordinator}=createApp(db,cfg);
const server=app.listen(cfg.port,'127.0.0.1',()=>console.log(`FitGraph API escuchando en 127.0.0.1:${cfg.port}`));
const stopRecovery=startRecovery(coordinator,cfg.retryInterval);
async function shutdown() { stopRecovery(); server.close(async()=>{await db.close(); process.exit(0);}); }
process.on('SIGINT',shutdown); process.on('SIGTERM',shutdown);
