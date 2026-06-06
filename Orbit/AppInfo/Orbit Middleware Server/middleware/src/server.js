'use strict';

require('dotenv').config();

const { validateEnvAtStartup, closeAllClients } = require('./turso');
const { startRotationScheduler }                = require('./tokenRotator');
const { DATABASES }                             = require('./databases');

// Fail fast if any DB env vars are missing
validateEnvAtStartup();

const app = require('./app');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = '127.0.0.1'; // Caddy proxies externally — never expose port 3000 directly

app.listen({ port: PORT, host: HOST }, (err) => {
  if (err) {
    app.log.fatal(err, 'Failed to start server');
    process.exit(1);
  }

  // Start token rotation scheduler after server is listening.
  // Builds the list of databases that need rotation from databases.js.
  const dbsToRotate = Object.entries(DATABASES).map(([dbKey, config]) => ({
    dbKey,
    dbName:   config.tursoDbName,
    tokenEnv: config.tokenEnv,
  }));

  startRotationScheduler(dbsToRotate, app.log);
});

const shutdown = async (signal) => {
  app.log.info({ signal }, 'Shutting down gracefully...');
  await closeAllClients();
  await app.close();
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
