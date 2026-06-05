'use strict';

const Fastify = require('fastify');
const { verifyToken } = require('./auth');
const { getClient } = require('./turso');
const { validateWriteBody } = require('./validate');
const { DATABASES } = require('./databases');

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
    transport:
      process.env.NODE_ENV !== 'production'
        ? { target: 'pino-pretty' }
        : undefined,
  },
});

// ─── Health check (no auth) ───────────────────────────────────────────────────
app.get('/health', async (_req, reply) => {
  reply.send({ status: 'ok', ts: Date.now() });
});

// ─── Auth hook: every non-health route requires a valid Supabase JWT ──────────
app.addHook('preHandler', async (req, reply) => {
  if (req.routerPath === '/health') return;

  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'Missing or malformed Authorization header' });
  }

  const token = authHeader.slice(7);
  const payload = verifyToken(token);
  if (!payload) {
    return reply.code(401).send({ error: 'Invalid or expired token' });
  }

  req.userId = payload.sub;
});

// ─── Helper: resolve and validate db key from request body ───────────────────
function resolveDb(dbKey, reply) {
  if (!dbKey || typeof dbKey !== 'string') {
    reply.code(400).send({ error: 'Missing "db" field. Specify which database to write to.' });
    return null;
  }
  if (!DATABASES[dbKey]) {
    reply.code(400).send({
      error: `Unknown database "${dbKey}". Valid options: ${Object.keys(DATABASES).join(', ')}`,
    });
    return null;
  }
  return DATABASES[dbKey];
}

// ─── POST /write — single write, waits for Turso confirmation ────────────────
//
// Body:
//   {
//     db:            string   — which database (key from databases.js), e.g. "main"
//     sql:           string   — parameterised SQL write statement
//     args:          Array    — positional args for the ?  placeholders
//     fireAndForget: boolean  — optional, default false
//                              if true: responds 202 immediately, writes in background
//                              if false: waits for Turso, responds with rowsAffected
//   }
//
app.post('/write', {
  schema: {
    body: {
      type: 'object',
      required: ['db', 'sql', 'args'],
      properties: {
        db:            { type: 'string', minLength: 1 },
        sql:           { type: 'string', minLength: 1 },
        args:          { type: 'array' },
        fireAndForget: { type: 'boolean' },
      },
    },
  },
}, async (req, reply) => {
  const { db: dbKey, sql, args, fireAndForget = false } = req.body;

  const dbConfig = resolveDb(dbKey, reply);
  if (!dbConfig) return;

  const validationError = validateWriteBody(sql, args, dbConfig.allowedTables);
  if (validationError) {
    return reply.code(400).send({ error: validationError });
  }

  const client = getClient(dbKey);

  if (fireAndForget) {
    reply.code(202).send({ status: 'queued' });
    client.execute({ sql, args }).catch((err) => {
      app.log.error({ err, sql, dbKey }, 'fire-and-forget write failed');
    });
    return;
  }

  try {
    const result = await client.execute({ sql, args });
    reply.send({
      rowsAffected:     result.rowsAffected,
      lastInsertRowid:  result.lastInsertRowid?.toString() ?? null,
    });
  } catch (err) {
    app.log.error({ err, sql, dbKey }, 'write failed');
    reply.code(500).send({ error: 'Write failed', detail: err.message });
  }
});

// ─── POST /batch — multiple writes in a single Turso transaction ──────────────
//
// Body:
//   {
//     db:            string   — which database (key from databases.js)
//     queries:       Array    — [{ sql, args }, ...]  max 200 per request
//     fireAndForget: boolean  — optional, default false
//   }
//
// Use this for feedEngine background sync (replaces turso.batch() in Electron).
//
app.post('/batch', {
  schema: {
    body: {
      type: 'object',
      required: ['db', 'queries'],
      properties: {
        db:            { type: 'string', minLength: 1 },
        fireAndForget: { type: 'boolean' },
        queries: {
          type: 'array',
          minItems: 1,
          maxItems: 200,
          items: {
            type: 'object',
            required: ['sql', 'args'],
            properties: {
              sql:  { type: 'string', minLength: 1 },
              args: { type: 'array' },
            },
          },
        },
      },
    },
  },
}, async (req, reply) => {
  const { db: dbKey, queries, fireAndForget = false } = req.body;

  const dbConfig = resolveDb(dbKey, reply);
  if (!dbConfig) return;

  for (const q of queries) {
    const err = validateWriteBody(q.sql, q.args, dbConfig.allowedTables);
    if (err) return reply.code(400).send({ error: err, offendingSql: q.sql });
  }

  const client = getClient(dbKey);

  if (fireAndForget) {
    reply.code(202).send({ status: 'queued', count: queries.length });
    client.batch(queries).catch((err) => {
      app.log.error({ err, dbKey }, 'fire-and-forget batch failed');
    });
    return;
  }

  try {
    const results = await client.batch(queries);
    reply.send({
      count:        results.length,
      rowsAffected: results.reduce((sum, r) => sum + (r.rowsAffected || 0), 0),
    });
  } catch (err) {
    app.log.error({ err, dbKey }, 'batch write failed');
    reply.code(500).send({ error: 'Batch failed', detail: err.message });
  }
});

module.exports = app;
