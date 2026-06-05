'use strict';

require('dotenv').config();

// Validate all DB env vars before starting — fail fast with a clear message
const { validateEnvAtStartup, closeAllClients } = require('./turso');
validateEnvAtStartup();

const app = require('./app');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = '127.0.0.1'; // Caddy proxies externally; never expose directly

app.listen({ port: PORT, host: HOST }, (err) => {
  if (err) {
    app.log.fatal(err, 'Failed to start server');
    process.exit(1);
  }
});

const shutdown = async (signal) => {
  app.log.info({ signal }, 'Shutting down gracefully...');
  await closeAllClients();
  await app.close();
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
