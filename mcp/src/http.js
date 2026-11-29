/* Sommerwire MCP — RF.Guru fork contribution, Apache-2.0. See the repository LICENSE for scope. */
import { createHttpServer, httpConfig } from './http-server.js';
import { log } from './tools.js';

const config = httpConfig();
const server = createHttpServer(config);
server.on('error', () => {
  log('HTTP listener failed.');
  process.exitCode = 1;
});
server.listen(config.port, config.bind, () => log('HTTP listening on ' + config.bind + ':' + config.port));

function shutdown() {
  server.close();
  server.closeAllConnections();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
